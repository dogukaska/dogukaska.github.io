importScripts("/pdf-epub/vendor/jszip.min.js");

self.onmessage = async ({ data: { entries, total } }) => {
  try {
    const zip = new JSZip();
    for (const { file, pathname } of entries) {
      zip.file(pathname, file, { date: new Date(file.lastModified) });
    }
    const compressed = await zip.generateAsync({
      type: "blob", compression: "DEFLATE", compressionOptions: { level: 9 },
    });
    let result = compressed;
    if (compressed.size >= total) {
      const stored = await zip.generateAsync({ type: "blob", compression: "STORE" });
      if (stored.size < compressed.size) result = stored;
    }
    self.postMessage({ result });
  } catch {
    self.postMessage({ error: true });
  }
};
