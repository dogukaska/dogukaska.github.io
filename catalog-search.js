const normalize = text => text.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("ı", "i");

const mergeQueries = new Set(["pdf birlestir", "pdf birlestirme", "pdfleri birlestir"]);
const mergePath = "/belge/pdf/?arac=birlestir";

export function setupCatalogSearch({ catalog, picker, grid }) {
  const input = document.getElementById("tool-search");
  const back = document.getElementById("category-back");
  const empty = document.getElementById("no-tools");
  let categoryHash = location.hash;

  function render() {
    if (location.hash !== categoryHash) {
      categoryHash = location.hash;
      input.value = "";
    }
    const text = normalize(input.value).trim().replace(/\s+/g, " ");
    const merge = mergeQueries.has(text.replace(/^pdf['’]leri\b/, "pdfleri"));
    const query = text.replace(/\bkare kod\b/g, "karekod").split(" ");
    const searching = Boolean(text);
    const groups = [...grid.querySelectorAll(".category")];
    const selected = groups.find(group => "#" + group.id === categoryHash);
    catalog.classList.toggle("catalog-searching", searching);
    picker.hidden = searching || Boolean(selected);
    back.hidden = searching || !selected;
    grid.hidden = !searching && !selected;
    grid.dataset.mode = searching ? "search" : "category";
    let total = 0;
    for (const group of groups) {
      let count = 0;
      for (const entry of group.querySelectorAll("[data-search]")) {
        const keywords = searching ? normalize(entry.dataset.search) : "";
        entry.hidden = searching && (merge
          ? entry.querySelector(".app").getAttribute("href") !== mergePath
          : !query.every(word => keywords.includes(word)));
        if (!entry.hidden) count++;
      }
      group.hidden = searching ? !count : group !== selected;
      total += count;
    }
    empty.hidden = !searching || total !== 0;
  }

  const plainClick = event => event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

  picker.addEventListener("click", event => {
    const tile = event.target.closest(".category-tile[href^='#']");
    if (!tile || !plainClick(event)) return;
    event.preventDefault();
    history.pushState(null, "", tile.hash);
    render();
    document.getElementById("category-" + tile.hash.slice(1)).focus();
  });
  back.addEventListener("click", event => {
    if (!plainClick(event)) return;
    event.preventDefault();
    const previous = [...picker.querySelectorAll("a")].find(tile => tile.hash === location.hash);
    history.pushState(null, "", location.pathname + location.search);
    render();
    previous?.focus();
  });

  input.addEventListener("input", render);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || !input.value) return;
    // The first Escape dismisses an open tool explanation, not the search underneath.
    if (event.target.closest?.("[data-tooltip-toggle]") && document.querySelector("#dc-tooltip:not([hidden])")) return;
    event.preventDefault();
    input.value = "";
    render();
    input.focus();
  }, { capture: true });
  window.addEventListener("pageshow", render);
  window.addEventListener("hashchange", render);
  window.addEventListener("popstate", render);
  render();
  return render;
}
