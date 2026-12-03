import { $, download, element } from "../../gunluk/common.js";
import { entryNames, fitsClassicZip } from "../zip-olustur/names.js";
import { compressNative, compressZip, compressXz } from "./compression.js?v=2";

const form = $("compress-form");
const input = $("compress-files");
const modes = Array.from(form.elements.output);
const run = $("compress-run");
const cancel = $("compress-cancel");
const status = $("compress-status");
const archiveResult = $("compress-result");
const nativeResult = $("native-result");
const summary = $("compress-summary");
const save = $("compress-download");
const saveZip = $("compress-zip");
const formats = new Set(["pdf", "png", "docx", "xlsx", "pptx", "epub"]);
const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
let operation;

function sizeLabel(bytes) {
  if (bytes < 1024) return number.format(bytes) + " B";
  if (bytes < 1024 ** 2) return number.format(bytes / 1024) + " KB";
  if (bytes < 1024 ** 3) return number.format(bytes / (1024 ** 2)) + " MB";
  return number.format(bytes / (1024 ** 3)) + " GB";
}

function sizeChange(before, after, sameSize) {
  const difference = sizeLabel(before) + " → " + sizeLabel(after);
  if (after >= before) return difference + " · " + sameSize;
  const percent = (before - after) * 100 / before;
  return difference + " · " + (percent < 0.01 ? "%0,01’den az" : "%" + number.format(percent)) + " daha küçük";
}

function reset() {
  run.disabled = !input.files.length;
  run.hidden = false;
  status.textContent = "";
  archiveResult.hidden = nativeResult.hidden = true;
  nativeResult.replaceChildren();
  save.onclick = null;
  saveZip.onclick = null;
}

async function processFiles(files, names, signal) {
  const fragment = document.createDocumentFragment();
  for (const [index, file] of files.entries()) {
    status.textContent = (index + 1) + " / " + files.length + " dosya işleniyor…";
    const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
    const supported = formats.has(extension);
    const smaller = supported ? await compressNative(file, extension, signal).catch(() => null) : null;
    signal.throwIfAborted();

    const label = element("span", file.name);
    const detail = smaller ? sizeChange(file.size, smaller.size, "")
      : sizeLabel(file.size) + (supported ? " · Kayıpsız olarak küçültülemedi."
        : " · Bu biçimde kayıpsız küçültme desteklenmiyor.");
    label.append(element("small", detail, { class: "muted" }));
    const button = element("button", smaller ? extension.toUpperCase() + " indir" : "Orijinali indir", {
      type: "button", class: "primary",
    });
    const name = names[index];
    const outputName = smaller ? name.replace(/\.[^.]+$/, "-sikistirilmis$&") : name;
    button.addEventListener("click", () => download(smaller ?? file, outputName));
    const row = element("li", undefined, { class: "line" });
    row.append(label, button);
    fragment.append(row);
  }
  nativeResult.replaceChildren(fragment);
  nativeResult.hidden = false;
  status.textContent = "İndirmeye hazır.";
}

async function processArchive(files, names, signal) {
  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  const entries = files.map((file, index) => ({ file, pathname: names[index] }));
  status.textContent = "ZIP sıkıştırılıyor…";
  const zip = await compressZip(entries, total, signal);
  status.textContent = "Daha küçük bir arşiv deneniyor…";
  const xz = await compressXz(entries, zip.size, signal).catch(() => null);
  signal.throwIfAborted();

  const smallest = xz ?? zip;
  summary.textContent = sizeChange(total, smallest.size, "Arşiv daha küçük olmadı.");
  save.textContent = xz ? "TAR.XZ indir" : "ZIP indir";
  save.onclick = () => download(smallest, xz ? "dosyalar.tar.xz" : "dosyalar.zip");
  saveZip.hidden = !xz;
  saveZip.onclick = xz ? () => download(zip, "dosyalar.zip") : null;
  archiveResult.hidden = false;
  status.textContent = "Arşiv hazır.";
}

input.addEventListener("change", reset);
for (const mode of modes) mode.addEventListener("change", reset);
cancel.addEventListener("click", () => operation?.abort());

form.addEventListener("submit", async event => {
  event.preventDefault();
  const files = Array.from(input.files);
  if (!files.length || operation) return;
  const names = entryNames(files.map(file => file.name));
  const archive = form.elements.output.value === "archive";
  if (archive && !fitsClassicZip(files, names)) {
    status.textContent = "Bu dosya grubu ZIP boyut sınırını aşıyor. Dosyaları daha küçük gruplar halinde seç.";
    return;
  }

  operation = new AbortController();
  const { signal } = operation;
  input.disabled = run.disabled = true;
  for (const mode of modes) mode.disabled = true;
  cancel.hidden = false;
  archiveResult.hidden = nativeResult.hidden = true;
  try {
    if (archive) await processArchive(files, names, signal);
    else await processFiles(files, names, signal);
    run.hidden = true;
  } catch {
    status.textContent = signal.aborted ? "Sıkıştırma iptal edildi." : "Sıkıştırma tamamlanamadı. Daha az dosyayla tekrar dene.";
  } finally {
    operation = null;
    input.disabled = run.disabled = false;
    for (const mode of modes) mode.disabled = false;
    cancel.hidden = true;
  }
});

input.disabled = false;
