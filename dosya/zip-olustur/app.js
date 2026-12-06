import { $, download, element } from "/gunluk/common.js?v=1";
import { archiveName, entryNames } from "./names.js?v=1";

import { createZip } from "../lib/zip.js?v=1";

const fileInput = $("zip-files");
const name = $("zip-name");
const form = $("zip-form");
const list = $("zip-list");
const run = $("zip-run");
const progress = $("zip-progress");
const status = $("zip-status");

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });
const files = [];
let busy = false;

function render() {
  const names = entryNames(files.map(file => file.name));
  const total = files.reduce((sum, file) => sum + file.size, 0);
  $("zip-size").textContent = files.length
    ? files.length + " dosya · " + number.format(total / (1024 * 1024)) + " MB"
    : "";
  const entries = names.map((label, index) => {
    const row = element("li", undefined, { class: "line" });
    const remove = element("button", "Kaldır", { type: "button", "aria-label": label + " dosyasını kaldır" });
    remove.disabled = busy;
    remove.addEventListener("click", () => {
      files.splice(index, 1);
      status.textContent = "";
      render();
      fileInput.focus();
    });
    row.append(element("span", label), remove);
    return row;
  });
  list.replaceChildren(...entries);
  run.disabled = busy || !files.length;
  fileInput.disabled = name.disabled = busy;
  return names;
}

fileInput.addEventListener("change", () => {
  for (const file of fileInput.files) files.push(file);
  fileInput.value = "";
  status.textContent = "";
  render();
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || !files.length) return;
  busy = true;
  const names = render();
  status.textContent = "ZIP hazırlanıyor…";
  progress.hidden = false;
  progress.value = 0;
  try {
    const blob = await createZip(files, names, ({ percent }) => { progress.value = percent; });
    download(blob, archiveName(name.value));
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
