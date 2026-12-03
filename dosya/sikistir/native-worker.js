const pngSignature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const maxExpandedBytes = 128 * 1024 * 1024;
const decoder = new TextDecoder();
const officeParts = {
  docx: "word/document.xml",
  xlsx: "xl/workbook.xml",
  pptx: "ppt/presentation.xml",
};
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function recompressDeflate(source, limit = maxExpandedBytes) {
  let length = 0;
  const bounded = new TransformStream({
    transform(chunk, controller) {
      length += chunk.byteLength;
      if (length > limit) throw Error("Dosya çok büyük.");
      controller.enqueue(chunk);
    },
  });
  const stream = source.stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .pipeThrough(bounded)
    .pipeThrough(new CompressionStream("deflate"));
  return new Response(stream).blob();
}

async function shrinkPdf(file) {
  importScripts("/belge/vendor/pdf-lib.min.js?v=1.17.1");
  const { PDFDocument, PDFDict, PDFName, PDFRawStream } = self.PDFLib;
  const doc = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false, throwOnInvalidObject: true,
  });
  const name = value => PDFName.of(value);
  const objects = doc.context.enumerateIndirectObjects();
  if (doc.catalog.has(name("Perms")) || objects.some(([, value]) => {
    if (!(value instanceof PDFDict)) return false;
    return value.has(name("ByteRange")) || value.get(name("Type")) === name("Sig");
  })) return null;

  if (typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined") {
    const filterKey = name("Filter");
    const flate = name("FlateDecode");
    for (const [ref, value] of objects) {
      if (!(value instanceof PDFRawStream) || value.getContentsSize() < 1024) continue;
      const filter = value.dict.lookup(filterKey);
      if (filter && filter !== flate) continue;
      const contents = new Blob([value.getContents()]);
      const candidate = filter ? await recompressDeflate(contents).catch(() => null)
        : await new Response(contents.stream().pipeThrough(new CompressionStream("deflate"))).blob();
      if (!candidate || candidate.size + (filter ? 0 : 24) >= contents.size) continue;
      const dict = value.dict.clone();
      dict.set(filterKey, flate);
      doc.context.assign(ref, PDFRawStream.of(dict, new Uint8Array(await candidate.arrayBuffer())));
    }
  }
  const result = await doc.save({ useObjectStreams: true, updateFieldAppearances: false, addDefaultPage: false });
  return new Blob([result], { type: "application/pdf" });
}

async function shrinkPng(file) {
  if (typeof CompressionStream === "undefined" || typeof DecompressionStream === "undefined") return null;
  const data = new Uint8Array(await file.arrayBuffer());
  if (!pngSignature.every((byte, i) => data[i] === byte)) return null;
  const view = new DataView(data.buffer);
  const parts = [pngSignature];
  const pixels = [];
  let imageSlot = -1;
  let ended = false;
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > data.length) return null;
    const type = decoder.decode(data.subarray(offset + 4, offset + 8));
    if (offset === 8 && (type !== "IHDR" || length !== 13)) return null;
    if (type === "dSIG" || crc32(data.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)) return null;
    if (type === "IDAT") {
      if (imageSlot === -1) {
        imageSlot = parts.length;
        parts.push(null);
      }
      if (parts.length !== imageSlot + 1) return null;
      pixels.push(data.subarray(offset + 8, end - 4));
    } else {
      parts.push(data.subarray(offset, end));
    }
    if (type === "IEND") {
      ended = length === 0 && end === data.length;
      break;
    }
    offset = end;
  }
  if (!ended || imageSlot === -1) return null;
  const imageData = await recompressDeflate(new Blob(pixels));
  const chunk = new Uint8Array(imageData.size + 12);
  const header = new DataView(chunk.buffer);
  header.setUint32(0, imageData.size);
  chunk.set([73, 68, 65, 84], 4);
  chunk.set(new Uint8Array(await imageData.arrayBuffer()), 8);
  header.setUint32(chunk.length - 4, crc32(chunk.subarray(4, chunk.length - 4)));
  parts[imageSlot] = chunk;
  return new Blob(parts, { type: "image/png" });
}

function zipEntryCount(data) {
  const view = new DataView(data);
  // ZIP son kaydı en çok 65.535 bayt yorum içerebilir.
  for (let offset = view.byteLength - 22; offset >= Math.max(0, view.byteLength - 65_557); offset--) {
    if (view.getUint32(offset, true) !== 0x06054b50) continue;
    if (offset + 22 + view.getUint16(offset + 20, true) !== view.byteLength) continue;
    if (view.getUint32(offset + 4, true) !== 0) return null;
    const count = view.getUint16(offset + 10, true);
    return count !== 65535 && view.getUint16(offset + 8, true) === count ? count : null;
  }
  return null;
}

function unpackEntry(entry, length, crc) {
  return new Promise((resolve, reject) => {
    const bytes = new Uint8Array(length);
    const stream = entry.internalStream("uint8array");
    let offset = 0;
    stream.on("data", chunk => {
      if (offset + chunk.length > length) {
        stream.pause();
        reject(Error("ZIP girdisi geçersiz."));
        return;
      }
      bytes.set(chunk, offset);
      offset += chunk.length;
    });
    stream.on("error", reject);
    stream.on("end", () => {
      if (offset === length && crc32(bytes) === (crc >>> 0)) resolve(bytes);
      else reject(Error("ZIP girdisi doğrulanamadı."));
    });
    stream.resume();
  });
}

async function shrinkPackage(file, extension) {
  const bytes = await file.arrayBuffer();
  const count = zipEntryCount(bytes);
  if (!count) return null;
  importScripts("/pdf-epub/vendor/jszip.min.js?v=3.10.1");
  const zip = await self.JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files);
  const ebook = extension === "epub";
  if (entries.length !== count || entries.some(entry => {
    return (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name)
      || /(?:^|\/)(?:_xmlsignatures|META-INF\/(?:signatures|rights|encryption)\.xml)(?:\/|$)/i.test(entry.name);
  })) return null;
  const required = ebook
    ? ["mimetype", "META-INF/container.xml"]
    : ["[Content_Types].xml", "_rels/.rels", officeParts[extension]];
  if (required.some(path => !zip.file(path))) return null;

  let expanded = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    // JSZip 3.10.1 exposes the recorded size and CRC on its loaded data object.
    // JSZip converts empty members to a resolved promise.
    if (entry._data instanceof Promise) {
      if ((await entry._data)?.length !== 0) return null;
      continue;
    }
    const size = entry._data?.uncompressedSize;
    if (!Number.isSafeInteger(size) || size < 0 || !Number.isInteger(entry._data.crc32)) return null;
    expanded += size;
    if (expanded > maxExpandedBytes) return null;
  }

  const output = new self.JSZip();
  const mime = zip.file("mimetype");
  for (const entry of ebook ? [mime, ...entries.filter(entry => entry !== mime)] : entries) {
    const body = entry.dir ? null : entry._data instanceof Promise ? new Uint8Array()
      : await unpackEntry(entry, entry._data.uncompressedSize, entry._data.crc32);
    if (ebook && entry === mime && decoder.decode(body) !== "application/epub+zip") return null;
    if (!ebook && entry.name === "[Content_Types].xml" && /digital-signature/i.test(decoder.decode(body))) return null;
    output.file(entry.name, body, {
      dir: entry.dir, date: entry.date, comment: entry.comment, createFolders: false,
      unixPermissions: entry.unixPermissions, dosPermissions: entry.dosPermissions,
      compression: ebook && entry === mime ? "STORE" : "DEFLATE", compressionOptions: { level: 9 },
    });
  }
  const mimeType = ebook ? "application/epub+zip" : {
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  }[extension];
  return output.generateAsync({ type: "blob", mimeType, comment: zip.comment });
}

self.onmessage = async ({ data: { file, extension } }) => {
  try {
    const candidate = await (extension === "pdf" ? shrinkPdf(file)
      : extension === "png" ? shrinkPng(file)
        : shrinkPackage(file, extension));
    self.postMessage({ result: candidate?.size > 0 && candidate.size < file.size ? candidate : null });
  } catch {
    self.postMessage({ result: null });
  }
};
