import { CATEGORIES } from "./apps.js?v=20261129a";
import { icon } from "./icons.js?v=20261129a";
import { setupCatalogSearch } from "./catalog-search.js?v=20261129a";

const visiblePerCategory = 6;
const pinKey = "dijital-caki-sabitlenenler-v1";
const defaultPins = ["/belge/", "/qr/oku/"];
const apps = new Map(CATEGORIES.flatMap(category => category.apps.map(app => [app.url, app])));
const categoryIcons = {
  not: "note", foto: "image", video: "video", belge: "scan", takip: "exchange",
  kod: "qr", dosya: "file", hesaplama: "calculator", ev: "house", plan: "calendar",
};
const catalog = document.getElementById("catalog");
const picker = document.getElementById("category-picker");
const grid = document.getElementById("grid");
const pinnedSection = document.getElementById("pinned-tools");
const pinnedList = document.getElementById("pinned-list");
let pins = loadPins();

const rateStorageKey = "dijital-caki-hazir-kurlar-v1";
let lastRateAttempt = -Infinity;
const rateObserver = "IntersectionObserver" in window && !navigator.connection?.saveData
  ? new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) prepareRates();
  })
  : null;

async function prepareRates() {
  const startedAt = Date.now();
  if (document.hidden || !navigator.onLine || navigator.connection?.saveData || startedAt - lastRateAttempt < 30_000) return;
  try {
    const cached = JSON.parse(sessionStorage.getItem(rateStorageKey));
    if (cached?.market && startedAt - cached.startedAt >= 0 && startedAt - cached.startedAt < 30_000) return;
    lastRateAttempt = startedAt;
    const response = await fetch("https://turkishlirarates.com/data/v1/rates.json", {
      credentials: "omit", priority: "low", signal: AbortSignal.timeout?.(12_000),
    });
    if (!response.ok) return;
    const { market } = await response.json();
    if (market?.status !== "down" && Array.isArray(market?.currencies) && Array.isArray(market.gold_silver)) {
      sessionStorage.setItem(rateStorageKey, JSON.stringify({ startedAt, market }));
    }
  } catch {}
}

function loadPins() {
  try {
    const saved = JSON.parse(localStorage.getItem(pinKey));
    if (Array.isArray(saved)) return [...new Set(saved.filter(url => apps.has(url)))];
  } catch {}
  return [...defaultPins];
}

function paintPin(button) {
  const url = button.dataset.pin;
  const name = apps.get(url).name;
  const pinned = pins.includes(url);
  button.setAttribute("aria-pressed", String(pinned));
  button.setAttribute("aria-label", pinned ? `${name} sabitlemesini kaldır` : `${name} aracını sabitle`);
}

function toolRow(app) {
  const row = document.createElement("li");
  const link = document.createElement("a");
  link.className = "app";
  link.href = app.url;
  const glyph = document.createElement("span");
  glyph.className = "icon";
  glyph.innerHTML = icon(app.icon, 21);
  const details = document.createElement("span");
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = app.name;
  const description = document.createElement("span");
  description.className = "description";
  description.textContent = app.desc;
  details.append(label, description);
  link.append(glyph, details);

  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "tool-pin";
  pin.dataset.pin = app.url;
  pin.innerHTML = icon("pin", 16);
  paintPin(pin);
  row.append(link, pin);

  if (app.url === "/doviz/") {
    link.addEventListener("focus", prepareRates);
    link.addEventListener("pointerenter", prepareRates);
    rateObserver?.observe(link);
  }
  return row;
}

function renderPins() {
  const oldRateLink = pinnedList.querySelector('a[href="/doviz/"]');
  if (oldRateLink) rateObserver?.unobserve(oldRateLink);
  pinnedSection.hidden = !pins.length;
  pinnedList.replaceChildren(...pins.map(url => toolRow(apps.get(url))));
  grid.querySelectorAll("[data-pin]").forEach(paintPin);
}

for (const category of CATEGORIES) {
  if (!category.apps.length) continue;
  const tile = document.createElement("a");
  tile.className = "category-tile";
  tile.href = "#" + category.id;
  tile.innerHTML = icon(categoryIcons[category.id], 20);
  const title = document.createElement("span");
  title.textContent = category.name;
  tile.append(title);
  picker.append(tile);

  const section = document.createElement("section");
  section.id = category.id;
  section.hidden = true;
  const heading = document.createElement("h2");
  heading.id = "category-" + category.id;
  heading.textContent = category.name;
  heading.tabIndex = -1;
  section.setAttribute("aria-labelledby", heading.id);
  section.className = "category";
  const list = document.createElement("ul");
  list.className = "tool-list";
  list.id = "tools-" + category.id;
  list.setAttribute("role", "list");
  for (const [index, app] of category.apps.entries()) {
    const row = toolRow(app);
    row.dataset.search = [category.name, app.name, app.desc, app.terms].join(" ");
    if (index >= visiblePerCategory) {
      row.dataset.overflow = "";
      row.hidden = true;
    }
    list.append(row);
  }
  section.append(heading, list);
  if (category.apps.length > visiblePerCategory) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "category-more";
    more.textContent = "Diğer araçları gör";
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-controls", list.id);
    section.append(more);
  }
  grid.append(section);
}

catalog.addEventListener("click", event => {
  const button = event.target.closest("button[data-pin]");
  if (!button) return;
  const url = button.dataset.pin;
  pins = pins.includes(url) ? pins.filter(pin => pin !== url) : [...pins, url];
  try { localStorage.setItem(pinKey, JSON.stringify(pins)); } catch {}
  renderPins();
  if (!button.isConnected) {
    const other = [...grid.querySelectorAll("[data-pin]")].find(pin => pin.dataset.pin === url && !pin.closest("[hidden]"));
    (other || document.getElementById("tool-search")).focus({ preventScroll: true });
  }
});
window.addEventListener("storage", event => {
  if (event.key === pinKey || event.key === null) {
    pins = loadPins();
    renderPins();
  }
});

renderPins();
setupCatalogSearch({ catalog, picker, grid });
