import { $, download, element } from "/gunluk/common.js?v=1";
import { createZip } from "../lib/zip.js?v=1";

const input = $("rename-files");
const prefixInput = $("rename-prefix");
const run = $("rename-run");
const clear = $("rename-clear");
const progress = $("rename-progress");
const status = $("rename-status");
const files = [];
const encoder = new TextEncoder();
const invalid = /[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/u;
const reserved = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])\./i;
const archiveExtension = /\.tar\.(?:gz|bz2|xz|zst|lz|lzma|br)$/i;
let names = [];
let busy = false;

function render() {
  const prefix = prefixInput.value.trim().normalize("NFC");
  const width = Math.max(3, String(files.length).length);
  let error = invalid.test(prefix) || reserved.test(prefix) || /^\.+$/.test(prefix) ? "Önek için geçerli bir dosya adı yaz." : "";
  names = prefix && !error ? files.map((file, index) => {
    const compound = archiveExtension.exec(file.name);
    const dot = compound?.index ?? file.name.lastIndexOf(".");
    const extension = dot > 0 && dot < file.name.length - 1 ? file.name.slice(dot) : "";
    return prefix + "-" + String(index + 1).padStart(width, "0") + extension;
  }) : [];
  if (names.some(name => invalid.test(name) || /[. ]$/.test(name) || encoder.encode(name).length > 255)) {
    names = [];
    error = "Yeni adlardan biri çok uzun veya uzantısı geçersiz. Öneki kısalt ya da dosyaları kontrol et.";
  }

  $("rename-preview").hidden = !files.length;
  const rows = document.createDocumentFragment();
  for (const [index, file] of files.entries()) {
    const row = element("tr");
    row.append(element("td", file.name), element("td", names[index] || "—"));
    rows.append(row);
  }
  $("rename-rows").replaceChildren(rows);
  run.disabled = busy || !names.length;
  clear.hidden = !files.length;
  input.disabled = prefixInput.disabled = clear.disabled = busy;
  return error;
}

function update() {
  status.textContent = render();
}
input.addEventListener("change", () => {
  for (const file of input.files) files.push(file);
  input.value = "";
  update();
});
prefixInput.addEventListener("input", update);
clear.addEventListener("click", () => {
  files.length = 0;
  update();
  input.focus();
});
$("rename-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || !names.length) return;
  busy = true;
  render();
  status.textContent = "ZIP hazırlanıyor…";
  progress.value = 0;
  progress.hidden = false;
  try {
    const blob = await createZip(files, names, ({ percent }) => { progress.value = percent; });
    download(blob, "yeniden-adlandirilan-dosyalar.zip");
    status.textContent = "ZIP hazır.";
  } catch (error) {
    status.textContent = error.message || "ZIP oluşturulamadı.";
  } finally {
    busy = false;
    progress.hidden = true;
    render();
  }
});
render();
