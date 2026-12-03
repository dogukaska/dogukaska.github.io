import { $, download } from "../../gunluk/common.js";
import { entryNames, fitsClassicZip } from "../zip-olustur/names.js";
import { compressZip, compressXz } from "./compression.js?v=1";

const input = $("compress-files");
const run = $("compress-run");
const cancel = $("compress-cancel");
const status = $("compress-status");
const result = $("compress-result");
const summary = $("compress-summary");
const save = $("compress-download");
const saveZip = $("compress-zip");
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
let operation;

function sizeLabel(bytes) {
  if (bytes < 1024) return number.format(bytes) + " B";
  if (bytes < 1024 ** 2) return number.format(bytes / 1024) + " KB";
  if (bytes < 1024 ** 3) return number.format(bytes / (1024 ** 2)) + " MB";
  return number.format(bytes / (1024 ** 3)) + " GB";
}

input.addEventListener("change", () => {
  run.disabled = !input.files.length;
  run.hidden = false;
  status.textContent = "";
  result.hidden = true;
  save.onclick = null;
  saveZip.onclick = null;
});
cancel.addEventListener("click", () => operation?.abort());

$("compress-form").addEventListener("submit", async event => {
  event.preventDefault();
  const files = Array.from(input.files);
  if (!files.length || operation) return;
  const names = entryNames(files.map(file => file.name));
  if (!fitsClassicZip(files, names)) {
    status.textContent = "Bu dosya grubu ZIP boyut sınırını aşıyor. Dosyaları daha küçük gruplar halinde seç.";
    return;
  }

  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  const entries = files.map((file, index) => ({ file, pathname: names[index] }));
  operation = new AbortController();
  const { signal } = operation;
  input.disabled = run.disabled = true;
  cancel.hidden = false;
  result.hidden = true;
  status.textContent = "ZIP sıkıştırılıyor…";
  try {
    const zip = await compressZip(entries, total, signal);
    status.textContent = "Daha küçük bir arşiv deneniyor…";
    const xz = await compressXz(entries, zip.size, signal).catch(() => null);
    signal.throwIfAborted();

    const smallest = xz ?? zip;
    const difference = sizeLabel(total) + " → " + sizeLabel(smallest.size);
    const saving = total > smallest.size ? (total - smallest.size) / total : 0;
    summary.textContent = saving
      ? difference + " · %" + number.format(saving * 100) + " daha küçük"
      : difference + " · Arşiv daha küçük olmadı.";
    save.textContent = xz ? "TAR.XZ indir" : "ZIP indir";
    save.onclick = () => download(smallest, xz ? "dosyalar.tar.xz" : "dosyalar.zip");
    saveZip.hidden = !xz;
    saveZip.onclick = xz ? () => download(zip, "dosyalar.zip") : null;
    result.hidden = false;
    run.hidden = true;
    status.textContent = "Arşiv hazır.";
  } catch {
    status.textContent = signal.aborted ? "Sıkıştırma iptal edildi." : "Arşiv oluşturulamadı. Daha az dosyayla tekrar dene.";
  } finally {
    operation = null;
    input.disabled = run.disabled = false;
    cancel.hidden = true;
  }
});

input.disabled = false;
