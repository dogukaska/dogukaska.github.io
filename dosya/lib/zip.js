import { fitsClassicZip } from "../zip-olustur/names.js?v=1";

const alreadyCompressed = /\.(?:7z|aac|avif|bz2|docx|flac|gif|gz|heic|heif|jpe?g|m4a|mkv|mov|mp[34]|ogg|pdf|png|pptx|rar|webm|webp|xlsx|xz|zip)$/i;
let zipModule;

function loadZip() {
  zipModule ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/pdf-epub/vendor/jszip.min.js";
    script.onload = () => {
      script.remove();
      if (window.JSZip) resolve(window.JSZip);
      else reject(new Error("ZIP kitaplığı açılamadı."));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("ZIP kitaplığı yüklenemedi. Yeniden dene."));
    };
    document.head.append(script);
  }).catch(error => {
    zipModule = undefined;
    throw error;
  });
  return zipModule;
}

export async function createZip(files, names, onProgress) {
  if (!fitsClassicZip(files, names)) {
    throw new Error("Dosyalar tek bir ZIP için fazla büyük. Daha küçük gruplara ayırabilirsin.");
  }
  const JSZip = await loadZip();
  const zip = new JSZip();
  for (const [index, file] of files.entries()) {
    zip.file(names[index], file, {
      compression: alreadyCompressed.test(file.name) ? "STORE" : "DEFLATE",
      date: file.lastModified ? new Date(file.lastModified) : undefined,
    });
  }
  return zip.generateAsync({ type: "blob", streamFiles: true }, onProgress);
}
