const normalize = text => text.toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replaceAll("ı", "i");

export function setupCatalogSearch({ catalog, picker, grid }) {
  const input = document.getElementById("tool-search");
  const back = document.getElementById("category-back");
  const empty = document.getElementById("no-tools");
  const groups = [...grid.querySelectorAll(".category")];
  let categoryHash = location.hash;

  function render() {
    if (location.hash !== categoryHash) {
      categoryHash = location.hash;
      input.value = "";
    }
    const text = normalize(input.value).trim();
    const query = text.split(/\s+/);
    const searching = Boolean(text);
    const selected = groups.find(group => "#" + group.id === categoryHash);
    catalog.classList.toggle("catalog-searching", searching);
    picker.hidden = searching || Boolean(selected);
    back.hidden = searching || !selected;
    grid.hidden = !searching && !selected;
    grid.dataset.mode = searching ? "search" : "category";
    let total = 0;
    for (const group of groups) {
      let count = 0;
      const more = group.querySelector(".category-more");
      const expanded = more?.getAttribute("aria-expanded") === "true";
      if (more) more.hidden = searching;
      for (const entry of group.querySelectorAll("[data-search]")) {
        const keywords = normalize(entry.dataset.search);
        entry.hidden = searching
          ? !query.every(word => keywords.includes(word))
          : entry.hasAttribute("data-overflow") && !expanded;
        if (!entry.hidden) count++;
      }
      group.hidden = searching ? !count : group !== selected;
      total += count;
    }
    empty.hidden = !searching || total !== 0;
  }

  const plainClick = event => event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;

  picker.addEventListener("click", event => {
    const tile = event.target.closest(".category-tile");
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

  for (const group of groups) {
    const more = group.querySelector(".category-more");
    more?.addEventListener("click", () => {
      const open = more.getAttribute("aria-expanded") === "false";
      more.setAttribute("aria-expanded", String(open));
      more.textContent = open ? "Daha az göster" : "Diğer araçları gör";
      render();
      if (open) group.querySelector(".tool-list li:nth-child(7) .app")?.focus();
    });
  }

  input.addEventListener("input", render);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.isComposing || !input.value) return;
    event.preventDefault();
    input.value = "";
    render();
    input.focus();
  });
  window.addEventListener("pageshow", render);
  window.addEventListener("hashchange", render);
  window.addEventListener("popstate", render);
  render();
}
