// Keep a single, account-scoped copy of the last verified profile.
let database;
let writes = Promise.resolve();
function openCache() {
  database ??= new Promise(resolve => {
    const request = indexedDB.open("dc-profile-cache", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("profile");
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(null);
  }).catch(() => null);
  return database;
}

async function access(userId, mode, apply) {
  try {
    const db = await openCache();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("profile", mode);
      const store = tx.objectStore("profile");
      const request = store.get("latest");
      let result;
      request.onsuccess = () => {
        const previous = request.result?.userId === userId ? request.result : null;
        result = apply(store, previous);
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } catch { return null; }
}

export async function readProfileCache(userId) {
  const cached = await access(userId, "readonly", (_, previous) => previous);
  if (!cached?.name || !cached.head?.revision) return null;
  const photo = cached.photoBytes ? new Blob([cached.photoBytes], { type: cached.photoType }) : null;
  return { head: cached.head, profile: { name: cached.name, photo } };
}

export function writeProfileCache(userId, entry = null) {
  // Keep sign-out removal ordered even when reading the photo bytes takes time.
  writes = writes.then(async () => {
    const { name, photo } = entry?.profile ?? {};
    const photoBytes = photo ? await photo.arrayBuffer() : null;
    return access(userId, "readwrite", (store, previous) => {
      if (name) store.put({ userId, head: entry.head, name, photoBytes, photoType: photo?.type }, "latest");
      else if (previous) store.delete("latest");
    });
  }).catch(() => {});
  return writes;
}
