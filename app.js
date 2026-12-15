import { CATEGORIES } from "./apps.js?v=20261209standalone";
import { icon } from "./icons.js?v=20261208tooltip";
import { setupCatalogSearch } from "./catalog-search.js?v=20261215";

import { tooltips } from "./hesap/tooltip.js?v=3";
import { hasStoredSession, sessionStorageKey } from "./hesap/session.js?v=1";

tooltips();

const pinKey = "dijital-caki-sabitlenenler-v1";
const defaultPins = ["/belge/", "/qr/oku/"];
const apps = new Map(CATEGORIES.flatMap(category => category.apps.map(app => [app.url, app])));
const categoryIcons = {
  not: "note", "metin-veri": "note", foto: "image", video: "video", belge: "scan", takip: "exchange",
  kod: "qr", dosya: "file", hesaplama: "calculator", ev: "house", plan: "calendar", yonetim: "lock",
};
const catalog = document.getElementById("catalog");
const picker = document.getElementById("category-picker");
const grid = document.getElementById("grid");
const pinnedSection = document.getElementById("pinned-tools");
const pinnedList = document.getElementById("pinned-list");
let pins = loadPins();

function loadPins(fallback = defaultPins) {
  try {
    const saved = JSON.parse(localStorage.getItem(pinKey));
    // adresi değişen araçların sabitlemesi korunur
    const moved = { "/foto/hedef-boyut/": "/foto/?kb=500#sikistir" };
    if (Array.isArray(saved)) return [...new Set(saved.filter(url => typeof url === "string").map(url => {
      const path = url.replace(/^\/hesaplama\//, "/hesapkitap/");
      return moved[path] ?? path;
    }).filter(url => apps.has(url)))];
  } catch { return [...fallback]; }
  return [...defaultPins];
}

function paintPin(button) {
  const url = button.dataset.pin;
  const name = apps.get(url).name;
  const pinned = pins.includes(url);
  button.setAttribute("aria-pressed", String(pinned));
  const label = pinned ? `${name} sabitlemesini kaldır` : `${name} aracını sabitle`;
  button.setAttribute("aria-label", label);
  button.dataset.tooltip = label;
}

function toolRow(app) {
  const row = document.createElement("li");
  const link = document.createElement("a");
  link.className = "app";
  link.href = app.url;
  const glyph = document.createElement("span");
  glyph.className = "icon";
  glyph.innerHTML = icon(app.icon, 21);
  const label = document.createElement("span");
  label.className = "label";
  label.textContent = app.name;
  link.append(glyph, label);

  const info = document.createElement("button");
  info.type = "button";
  info.className = "tool-info";
  info.setAttribute("aria-label", app.name + " hakkında");
  info.dataset.tooltip = app.desc;
  info.dataset.tooltipToggle = "";
  info.innerHTML = icon("info", 16);

  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "tool-pin";
  pin.dataset.pin = app.url;
  pin.innerHTML = icon("pin", 16);
  paintPin(pin);
  row.append(link, info, pin);
  return row;
}

function renderPins() {
  pinnedSection.hidden = !pins.length;
  pinnedList.replaceChildren(...pins.map(url => toolRow(apps.get(url))));
  grid.querySelectorAll("[data-pin]").forEach(paintPin);
}

function addCategory(category) {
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
  list.setAttribute("role", "list");
  for (const app of category.apps) {
    const row = toolRow(app);
    row.dataset.search = [category.name, app.name, app.desc, app.terms].join(" ");
    list.append(row);
  }
  section.append(heading);
  if (category.apps.length) section.append(list);
  else if (category.emptyText) {
    const message = document.createElement("p");
    message.textContent = category.emptyText;
    section.append(message);
  }
  grid.append(section);
  return { tile, section };
}

for (const category of CATEGORIES) {
  if (category.apps.length) addCategory(category);
}

catalog.addEventListener("click", event => {
  const button = event.target.closest("button[data-pin]");
  if (!button) return;
  const url = button.dataset.pin;
  // Apply the requested action to the latest list, even before a storage event arrives.
  const remove = button.getAttribute("aria-pressed") === "true";
  const current = loadPins(pins);
  pins = remove ? current.filter(pin => pin !== url) : [...new Set([...current, url])];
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

window.addEventListener("pageshow", event => {
  if (event.persisted) { pins = loadPins(pins); renderPins(); }
});
renderPins();
const refreshCatalog = setupCatalogSearch({ catalog, picker, grid });
let adminCategory;
let adminWatcher;

function showAdminCategory(visible) {
  if (visible === Boolean(adminCategory)) return;
  if (visible) {
    adminCategory = addCategory({ id: "yonetim", name: "Yönetim", apps: [], emptyText: "Henüz yönetim aracı eklenmedi." });
  } else {
    adminCategory.tile.remove();
    adminCategory.section.remove();
    adminCategory = null;
  }
  refreshCatalog();
}

function watchAdminCategory() {
  if (!hasStoredSession()) {
    showAdminCategory(false);
    return;
  }
  if (adminWatcher) return;
  adminWatcher = import("./hesap/catalog-admin.js?v=1")
    .then(({ watchCatalogAdmin }) => watchCatalogAdmin(showAdminCategory))
    .catch(() => { adminWatcher = null; showAdminCategory(false); });
}

watchAdminCategory();
window.addEventListener("pageshow", watchAdminCategory);
window.addEventListener("storage", event => {
  if (event.key === sessionStorageKey || event.key === null) watchAdminCategory();
});


const accountPortrait = document.getElementById("catalog-account-photo");
const accountSymbol = document.querySelector("#catalog-account svg");
let portraitUrl;
let portraitPhoto = null;
let profileWatcher;

function paintAccountPortrait(state) {
  const photo = state?.profile?.photo ?? null;
  if (photo === portraitPhoto) return;
  portraitPhoto = photo;
  if (portraitUrl) URL.revokeObjectURL(portraitUrl);
  accountPortrait.hidden = true;
  accountSymbol.removeAttribute("hidden");
  portraitUrl = photo ? URL.createObjectURL(photo) : null;
  if (portraitUrl) accountPortrait.src = portraitUrl;
  else accountPortrait.removeAttribute("src");
}

accountPortrait.addEventListener("load", () => {
  if (portraitUrl && accountPortrait.src === portraitUrl && accountPortrait.naturalWidth) {
    accountPortrait.hidden = false;
    accountSymbol.setAttribute("hidden", "");
  }
});

function watchAccountPortrait() {
  if (!hasStoredSession()) { paintAccountPortrait(null); return; }
  if (profileWatcher) return;
  profileWatcher = import("./hesap/profile.js?v=4")
    .then(({ watchProfile }) => watchProfile(state => paintAccountPortrait(hasStoredSession() ? state : null), () => {}))
    .then(watcher => { if (!watcher) profileWatcher = null; })
    .catch(() => { profileWatcher = null; });
}
watchAccountPortrait();
window.addEventListener("pageshow", watchAccountPortrait);
window.addEventListener("storage", event => {
  if (event.key === sessionStorageKey || event.key === null) watchAccountPortrait();
});
