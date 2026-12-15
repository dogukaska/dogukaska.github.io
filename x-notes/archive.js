const stores = ["notes", "profiles", "drafts"];
const marker = "x-notes-backup-1";

export function pack(data) {
  const files = [];
  const json = JSON.stringify(data, (_, value) => {
    if (!(value instanceof Blob)) return value;
    return { file: files.push(value) - 1 };
  });
  const meta = new TextEncoder().encode(JSON.stringify({
    marker, data: JSON.parse(json), files: files.map(blob => [blob.size, blob.type]),
  }));
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, meta.length);
  return new Blob([size.buffer, meta, ...files], { type: "application/octet-stream" });
}

const validTime = time => Number.isSafeInteger(time) && Math.abs(time) <= 8_640_000_000_000_000;

export async function unpack(archive) {
  if (archive.size < 5) throw Error("Bu dosya geçerli bir X Notes yedeği değil.");
  const size = new DataView(await archive.slice(0, 4).arrayBuffer()).getUint32(0);
  if (size > archive.size - 4 || size > 32 * 1024 * 1024) throw Error("Yedek başlığı okunamadı.");
  const meta = JSON.parse(await archive.slice(4, 4 + size).text());
  if (meta.marker !== marker || !Array.isArray(meta.files)) throw Error("Bu dosya geçerli bir X Notes yedeği değil.");
  let offset = 4 + size;
  const files = meta.files.map(([length, type]) => {
    if (!Number.isSafeInteger(length) || length < 0 || offset + length > archive.size) throw Error("Yedekte eksik görsel var.");
    const blob = archive.slice(offset, offset + length, type);
    offset += length;
    return blob;
  });
  if (offset !== archive.size) throw Error("Yedek tamamlanmamış.");
  const data = JSON.parse(JSON.stringify(meta.data), (_, value) => {
    if (!value || typeof value !== "object" || Object.keys(value).length !== 1 || !Object.hasOwn(value, "file")) return value;
    if (!Number.isInteger(value.file) || !files[value.file]) throw Error("Yedekte eksik görsel var.");
    return files[value.file];
  });
  for (const name of stores) {
    if (!Array.isArray(data?.[name])) throw Error("Yedekte eksik kayıt var.");
    const ids = new Set();
    for (const row of data[name]) {
      if (typeof row?.id !== "string" || !row.id || ids.has(row.id)) throw Error("Yedekte geçersiz kayıt var.");
      ids.add(row.id);
      if (name === "notes" && (!validTime(row.createdAt)
        || (row.parentId != null && typeof row.parentId !== "string")
        || (row.deleted != null && typeof row.deleted !== "boolean"))) throw Error("Yedekte geçersiz not bilgisi var.");
      if (name === "drafts" && (!validTime(row.updatedAt) || row.deleted)) throw Error("Yedekte geçersiz taslak var.");
      if (name !== "profiles" && !row.deleted) {
        if (typeof row.content !== "string" || (name === "drafts" ? typeof row.tags !== "string" : !Array.isArray(row.tags)) || !Array.isArray(row.images)
          || row.images.some(image => !(image instanceof Blob))) throw Error("Yedekte geçersiz not var.");
      }
      if (name === "notes" && !row.deleted && row.tags.some(tag => typeof tag !== "string")) {
        throw Error("Yedekte geçersiz etiket var.");
      }
      if (name === "drafts" && row.imageIds != null && (!Array.isArray(row.imageIds)
        || row.imageIds.length !== row.images.length || row.imageIds.some(id => typeof id !== "string"))) {
        throw Error("Yedekte geçersiz taslak görseli var.");
      }
      if (name === "profiles" && (typeof row.name !== "string" || typeof row.handle !== "string"
        || ["photo", "banner"].some(key => row[key] != null && !(row[key] instanceof Blob)))) {
        throw Error("Yedekte geçersiz profil var.");
      }
    }
  }
  const parents = new Map(data.notes.map(note => [note.id, note.parentId]));
  const checked = new Set();
  for (const id of parents.keys()) {
    const visited = new Set();
    let next = id;
    while (next && !checked.has(next) && parents.has(next)) {
      if (visited.has(next)) throw Error("Yedekte geçersiz yanıt bağlantısı var.");
      visited.add(next);
      next = parents.get(next);
    }
    for (const reached of visited) checked.add(reached);
  }
  return data;
}
