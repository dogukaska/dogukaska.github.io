import { duplicateGroups } from "./compare.mjs?v=2";
const byId = id => document.getElementById(id);
const format = new Intl.NumberFormat("tr-TR");
const bytes = value => format.format(value) + " bayt";
const nameOf = file => file.webkitRelativePath || file.name;
let selected = [];
let task;

function stop() {
  task?.abort();
  task = undefined;
  byId("cancel").hidden = byId("progress").hidden = true;
  byId("run").disabled = !selected.length;
}
function select(input, other) {
  stop();
  other.value = "";
  selected = Array.from(input.files);
  const size = selected.reduce((sum, file) => sum + file.size, 0);
  byId("selection").textContent = selected.length ? selected.length + " dosya · " + bytes(size) : "";
  byId("run").disabled = !selected.length;
  byId("results").hidden = true;
  byId("status").textContent = "";
}
const files = byId("files");
const folder = byId("folder");
byId("folder-label").hidden = !("webkitdirectory" in folder);
files.onchange = () => select(files, folder);
folder.onchange = () => select(folder, files);
byId("cancel").onclick = () => {
  stop();
  byId("status").textContent = "İnceleme durduruldu.";
};

function item(text) {
  const li = document.createElement("li");
  li.textContent = text;
  return li;
}
byId("run").onclick = async () => {
  task?.abort();
  const controller = new AbortController();
  task = controller;
  const batch = selected;
  const progress = byId("progress");
  byId("run").disabled = true;
  byId("results").hidden = true;
  byId("cancel").hidden = false;
  byId("status").textContent = "İçerikler karşılaştırılıyor…";
  progress.max = 1;
  progress.value = 0;
  progress.hidden = false;
  try {
    const groups = await duplicateGroups(batch, controller.signal, value => { if (task === controller) progress.value = value; });
    if (task !== controller) return;
    const panel = byId("groups");
    panel.replaceChildren();
    let redundant = 0;
    for (const group of groups) {
      redundant += (group.length - 1) * group[0].size;
      const heading = document.createElement("h3");
      heading.textContent = group.length + " kopya · Dosya başına " + bytes(group[0].size);
      const list = document.createElement("ul");
      for (const file of group) list.append(item(nameOf(file)));
      panel.append(heading, list);
    }
    if (!groups.length) panel.textContent = "Seçimde aynı içeriğe sahip iki dosya bulunamadı.";
    const largest = [...batch].sort((a, b) => b.size - a.size).slice(0, 10);
    byId("largest").replaceChildren(...largest.map(f => item(nameOf(f) + " · " + bytes(f.size))));
    byId("status").textContent = groups.length + " kopya grubu · Fazladan kullanılan alan: " + bytes(redundant);
    byId("results").hidden = false;
  } catch {
    if (!controller.signal.aborted) byId("status").textContent = "Dosyalar okunamadı. Dosyaları yeniden seçip tekrar dene.";
  } finally {
    if (controller === task) {
      byId("cancel").hidden = progress.hidden = true;
      byId("run").disabled = !selected.length;
    }
  }
};
