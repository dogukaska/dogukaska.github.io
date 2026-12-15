export const changes = new EventTarget();

let database;

function openDatabase(onBlocked) {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open("x-notes", 3);
      request.onupgradeneeded = () => {
        for (const name of ["notes", "profiles", "drafts", "sync"]) {
          if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); database = undefined; };
        db.onclose = () => { database = undefined; };
        resolve(db);
      };
      request.onerror = () => { database = undefined; reject(request.error); };
      request.onblocked = onBlocked;
    });
  }
  return database;
}

export async function readAll(onBlocked) {
  const db = await openDatabase(onBlocked);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["notes", "profiles"], "readonly");
    const notes = transaction.objectStore("notes").getAll();
    const profiles = transaction.objectStore("profiles").getAll();
    transaction.oncomplete = () => resolve({
      notes: notes.result, profiles: profiles.result,
    });
    transaction.onabort = () => reject(transaction.error ?? new DOMException("Depolama işlemi tamamlanamadı.", "AbortError"));
  });
}

export async function readDrafts() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("drafts", "readonly");
    const drafts = transaction.objectStore("drafts").getAll();
    transaction.oncomplete = () => resolve(drafts.result);
    transaction.onabort = () => reject(transaction.error ?? new DOMException("Depolama işlemi tamamlanamadı.", "AbortError"));
  });
}

export async function write(name, apply, related = []) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction([name, ...related, "sync"], "readwrite");
    const store = transaction.objectStore(name);
    transaction.oncomplete = () => {
      changes.dispatchEvent(new Event("change"));
      resolve();
    };
    transaction.onabort = () => reject(transaction.error ?? new DOMException("Depolama işlemi tamamlanamadı.", "AbortError"));
    try {
      transaction.objectStore("sync").put({ id: "revision", value: crypto.randomUUID() });
      apply(store, transaction);
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
}


const records = ["notes", "profiles", "drafts"];

export async function snapshot(userId) {
  const db = await openDatabase();
  const tx = db.transaction([...records, "sync"], "readonly");
  const reads = records.map(name => tx.objectStore(name).getAll());
  const sync = tx.objectStore("sync");
  const revision = sync.get("revision");
  const checkpoint = sync.get("account:" + userId);
  const owner = sync.get("owner");
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve({
      data: Object.fromEntries(records.map((name, index) => [name, reads[index].result])),
      revision: revision.result?.value ?? null,
      checkpoint: checkpoint.result ?? null,
      owner: owner.result?.value ?? null,
    });
    tx.onabort = () => reject(tx.error);
  });
}

export async function checkpoint(userId, local, remote) {
  const db = await openDatabase();
  const tx = db.transaction("sync", "readwrite");
  const sync = tx.objectStore("sync");
  sync.put({ id: "owner", value: userId });
  sync.put({ id: "account:" + userId, local, remote });
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export async function replaceSnapshot(incoming, expected, { userId, remote, preserve = false } = {}) {
  const db = await openDatabase();
  const tx = db.transaction([...records, "sync"], "readwrite");
  const sync = tx.objectStore("sync");
  const previous = preserve ? records.map(name => tx.objectStore(name).getAll()) : [];
  const stored = sync.get("revision");
  const local = crypto.randomUUID();
  let conflict = false;
  stored.onsuccess = () => {
    if ((stored.result?.value ?? null) !== expected) {
      conflict = true;
      tx.abort();
      return;
    }
    if (previous.some(result => result.result.length)) {
      sync.put({ id: "recovery:" + local, date: Date.now(),
        data: Object.fromEntries(records.map((name, index) => [name, previous[index].result])) });
    }
    for (const name of records) {
      const store = tx.objectStore(name);
      store.clear();
      for (const entry of incoming[name]) store.add(entry);
    }
    sync.put({ id: "revision", value: local });
    if (userId) {
      sync.put({ id: "owner", value: userId });
      sync.put({ id: "account:" + userId, local, remote });
    }
  };
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(conflict ? Error("Notlar bu sırada değişti. Yeniden dene.") : tx.error);
  });
}

export async function recoveryCopies() {
  const db = await openDatabase();
  const tx = db.transaction("sync", "readonly");
  const query = tx.objectStore("sync").getAll(IDBKeyRange.bound("recovery:", "recovery;"));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(query.result.sort((a, b) => b.date - a.date));
    tx.onabort = () => reject(tx.error);
  });
}
