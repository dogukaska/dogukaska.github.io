const xzSignature = Uint8Array.of(0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00);

function withAbort(signal, work) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    Promise.resolve().then(work).then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", cancel);
    });
  });
}

export async function compressZip(entries, total, signal) {
  const worker = new Worker(new URL("./zip-worker.js?v=1", import.meta.url));
  try {
    return await withAbort(signal, () => new Promise((resolve, reject) => {
      worker.onmessage = ({ data: { result } }) => {
        if (result instanceof Blob && result.size >= 22) resolve(result);
        else reject(Error("ZIP oluşturulamadı."));
      };
      worker.onerror = reject;
      worker.onmessageerror = reject;
      worker.postMessage({ entries, total });
    }));
  } finally {
    worker.terminate();
  }
}

async function sameBytes(first, second) {
  if (first.size !== second.size) return false;
  const original = new Uint8Array(await first.arrayBuffer());
  const restored = new Uint8Array(await second.arrayBuffer());
  return original.every((byte, index) => byte === restored[index]);
}

export async function compressXz(entries, zipSize, signal) {
  if (entries.some(({ pathname }) => Object.hasOwn(Object.prototype, pathname))) return null;
  const { Archive, ArchiveFormat, ArchiveCompression } = await import("../arsiv/vendor/libarchive.js");
  const workers = [];
  const failure = new Promise((_, reject) => {
    Archive.init({
      getWorker() {
        const worker = new Worker(new URL("../arsiv/vendor/worker-bundle.js", import.meta.url), { type: "module" });
        worker.addEventListener("error", reject, { once: true });
        worker.addEventListener("messageerror", reject, { once: true });
        workers.push(worker);
        return worker;
      },
    });
  });
  try {
    return await withAbort(signal, () => Promise.race([failure, (async () => {
      const result = await Archive.write({
        files: entries, outputFileName: "dosyalar.tar.xz",
        compression: ArchiveCompression.XZ, format: ArchiveFormat.PAX,
      });
      if (result.size <= xzSignature.length || result.size >= zipSize) return null;
      const header = new Uint8Array(await result.slice(0, xzSignature.length).arrayBuffer());
      if (!xzSignature.every((byte, index) => byte === header[index])) return null;

      // Uzun ve Türkçe dosya adları dahil arşivdeki her girdiyi doğrula.
      signal.throwIfAborted();
      const archive = await Archive.open(result);
      await archive.extractFiles();
      const files = await archive.getFilesArray();
      if (files.length !== entries.length) return null;
      const originals = new Map(entries.map(({ pathname, file }) => [pathname, file]));
      for (const { file } of files) {
        signal.throwIfAborted();
        const original = originals.get(file.name);
        if (!original || !await sameBytes(original, file)) return null;
        originals.delete(file.name);
      }
      return result;
    })()]));
  } finally {
    for (const worker of workers) worker.terminate();
    Archive.init();
  }
}
