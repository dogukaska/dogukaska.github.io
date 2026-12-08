import { $, download, element } from "/gunluk/common.js?v=1";

const LIMIT = 500 * 1024 * 1024;
let mode = "lock", busy = false;
const size = (b) => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + " KB" : (b / 1048576).toLocaleString("tr-TR", { maximumFractionDigits: 1 }) + " MB";
const status = (t) => { $("status").textContent = t; };

function lib() {
  if (!window.zip) throw new Error("ZIP kitaplığı yüklenemedi. Sayfayı yenile.");
  window.zip.configure({ useWebWorkers: false });
  return window.zip;
}

function refresh() {
  const files = [...$("lock-files").files];
  $("lock-list").replaceChildren(...files.map((f) => element("li", `${f.name} · ${size(f.size)}`)));
  $("lock-run").disabled = busy || !files.length;
  $("unlock-run").disabled = busy || !$("unlock-file").files.length;
}

document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
  if (busy) return;
  mode = b.dataset.mode;
  document.querySelectorAll("[data-mode]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  $("lock-form").hidden = mode !== "lock";
  $("unlock-form").hidden = mode !== "unlock";
  status("");
}));
for (const [box, ids] of [["show1", ["pw1", "pw2"]], ["show3", ["pw3"]]]) {
  $(box).addEventListener("change", () => ids.forEach((id) => { $(id).type = $(box).checked ? "text" : "password"; }));
}
$("lock-files").addEventListener("change", refresh);
$("unlock-file").addEventListener("change", () => { $("unlock-list").replaceChildren(); status(""); refresh(); });

function setBusy(on) {
  busy = on;
  $("progress").hidden = !on;
  $("progress").value = 0;
  refresh();
}

$("lock-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const files = [...$("lock-files").files];
  const pw = $("pw1").value;
  if (pw.length < 6) return status("Parola en az 6 karakter olmalı.");
  if (pw !== $("pw2").value) return status("İki parola aynı değil.");
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > LIMIT) return status("Toplam boyut 500 MB’ı geçmemeli.");
  setBusy(true);
  status("Kilitleniyor…");
  try {
    const zip = lib();
    const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"), { password: pw, encryptionStrength: 3, zipCrypto: false });
    const seen = new Set();
    let done = 0;
    for (const file of files) {
      let name = file.name || "dosya", n = 2;
      while (seen.has(name.toLocaleLowerCase("tr"))) name = file.name.replace(/(\.[^.]*)?$/, ` (${n++})$1`);
      seen.add(name.toLocaleLowerCase("tr"));
      await writer.add(name, new zip.BlobReader(file), {
        lastModDate: file.lastModified ? new Date(file.lastModified) : undefined,
        level: /\.(jpe?g|png|heic|webp|mp4|mov|zip|pdf|mp3|m4a|docx|xlsx)$/i.test(name) ? 0 : 6,
        onprogress: (p, t) => { $("progress").value = Math.round(((done + (t ? p / t : 0) * file.size) / Math.max(total, 1)) * 100); },
      });
      done += file.size;
    }
    const blob = await writer.close();
    let name = $("lock-name").value.trim().replace(/[\\/:*?"<>|]+/g, " ") || (files.length === 1 ? files[0].name.replace(/\.[^.]+$/, "") + "-sifreli" : "sifreli");
    if (!/\.zip$/i.test(name)) name += ".zip";
    download(blob, name);
    status(`Kilitlendi: ${name} · ${size(blob.size)}. Parolayı güvenli bir yerde sakla.`);
  } catch (error) {
    status(error.message || "Dosyalar kilitlenemedi.");
  } finally { setBusy(false); }
});

$("unlock-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const file = $("unlock-file").files[0];
  if (!file) return;
  if (file.size > LIMIT) return status("500 MB’tan küçük bir ZIP seç.");
  setBusy(true);
  status("Açılıyor…");
  $("unlock-list").replaceChildren();
  let reader;
  try {
    const zip = lib();
    reader = new zip.ZipReader(new zip.BlobReader(file), { password: $("pw3").value });
    const entries = (await reader.getEntries()).filter((e) => !e.directory);
    if (!entries.length) throw new Error("Arşivde dosya yok.");
    // parolayı ilk dosyayla doğrula
    const files = [];
    for (const [i, entry] of entries.entries()) {
      const blob = await entry.getData(new zip.BlobWriter(), {
        onprogress: (p, t) => { $("progress").value = Math.round(((i + (t ? p / t : 0)) / entries.length) * 100); },
      });
      files.push({ name: entry.filename.split("/").pop() || entry.filename, blob });
    }
    $("unlock-list").replaceChildren(...files.map(({ name, blob }) => {
      const li = element("li");
      li.className = "line";
      const button = element("button", "İndir", { type: "button" });
      button.addEventListener("click", () => download(blob, name));
      li.append(element("span", `${name} · ${size(blob.size)}`), button);
      return li;
    }));
    status(`${files.length} dosya açıldı. İndirmek istediğine dokun.`);
  } catch (error) {
    const msg = String(error?.message || "");
    status(/password|parola|Invalid pass/i.test(msg) ? "Parola yanlış." : /encrypted|Encrypted/i.test(msg) && !$("pw3").value ? "Bu arşiv parolalı. Parolayı yaz." : "Arşiv açılamadı. Dosyayı ve parolayı kontrol et.");
  } finally {
    await reader?.close().catch(() => {});
    setBusy(false);
  }
});
refresh();
