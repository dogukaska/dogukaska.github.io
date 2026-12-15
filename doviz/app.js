import { number as parseAmount } from "../hesapkitap/amounts.js";
import { haremCurrencyCodes, watchHarem } from "./harem.js?v=3";

const haremMaxAge = 30_000;
const futureTolerance = 60_000;
const storageKey = "dijital-caki-harem-fiyatlari-v1";
const timezone = "Europe/Istanbul";
const priceFormat = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2, maximumFractionDigits: 4,
});
const totalFormat = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const clockFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, timeStyle: "medium",
});
const dateTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, dateStyle: "short", timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat("tr-TR", { timeZone: timezone, dateStyle: "short" });
const status = document.getElementById("rates-status");
const primaryCodes = ["USD", "EUR", "GBP"];
const otherCodes = haremCurrencyCodes.filter(code => !primaryCodes.includes(code));
const rows = [...primaryCodes, "HAREM_GRAM", ...otherCodes].map(code => ({ code }));
const amount = document.getElementById("rate-amount");
const unit = document.getElementById("rate-unit");
const cost = document.getElementById("rate-cost");
const value = document.getElementById("rate-value");
const flows = new Map([cost, value].map(output => [output, output.nextElementSibling]));
let flowReady = false;
const converterNote = document.getElementById("converter-note");
const currencies = new Intl.DisplayNames("tr", { type: "currency" });
const otherRates = document.getElementById("other-rates");
const rateTemplate = document.getElementById("rate-row-template");
for (const code of otherCodes) {
  const name = currencies.of(code);
  const row = rateTemplate.content.firstElementChild.cloneNode(true);
  row.dataset.rate = code;
  row.querySelector("th span").textContent = name;
  otherRates.append(row);
  unit.add(new Option(`${code} · ${name}`, code));
}
for (const row of rows) {
  const el = document.querySelector(`[data-rate="${row.code}"]`);
  row.buy = el.querySelector('[data-price="buy"]');
  row.sell = el.querySelector('[data-price="sell"]');
  row.time = el.querySelector("time");
  row.note = el.querySelector(".rate-note");
}

function validPrice(item) {
  const time = typeof item?.time === "string" ? Date.parse(item.time) : NaN;
  return Number.isFinite(time) && time <= Date.now() + futureTolerance &&
    Number.isFinite(item.buy) && item.buy > 0 && Number.isFinite(item.sell) && item.sell >= item.buy;
}

function loadSaved(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

const cached = loadSaved(storageKey);
for (const row of rows) {
  if (validPrice(cached?.[row.code])) row.last = cached[row.code];
}
const gram = rows.find(row => row.code === "HAREM_GRAM");
if (!gram.last) {
  const savedGram = loadSaved("dijital-caki-harem-gram-v1");
  if (validPrice(savedGram)) gram.last = savedGram;
}

let connectionState = navigator.onLine ? "connecting" : "unavailable";
let expiryTimer, savedAt = -Infinity;

function renderTotal(output, total) {
  const formatted = total === null ? "—" : totalFormat.format(total) + " TL";
  if (output.value !== formatted) output.value = formatted;
  const flow = flows.get(output);
  // Very wide totals need the plain result so the digits can wrap on a phone.
  const showFlow = flowReady && total !== null && formatted.length <= 14;
  if (showFlow && flow.value !== total) {
    flow.animated = !flow.hidden;
    flow.update(total);
  }
  flow.hidden = !showFlow;
  output.classList.toggle("visual-fallback", showFlow);
}

function renderConverter() {
  const input = amount.value.trim();
  let quantity = NaN;
  if (input) {
    try {
      const parsed = parseAmount(input);
      if (parsed >= 0) quantity = parsed;
    } catch {}
  }
  const row = rows.find(row => row.code === unit.value);
  const quote = row?.last;
  const costAmount = quantity * quote?.sell;
  const valueAmount = quantity * quote?.buy;
  const canConvert = Number.isFinite(costAmount) && Number.isFinite(valueAmount);
  renderTotal(cost, canConvert ? costAmount : null);
  renderTotal(value, canConvert ? valueAmount : null);
  let note = "";
  if (input && !Number.isFinite(quantity)) note = "Geçerli bir miktar gir.";
  else if (input && !quote && connectionState !== "connecting") note = "Hesaplama için fiyat alınamadı.";
  else if (input && quote && !canConvert) note = "Daha küçük bir miktar gir.";
  else if (canConvert && !row.current) note = "Son alınan fiyatla hesaplandı.";
  if (converterNote.textContent !== note) converterNote.textContent = note;
  converterNote.hidden = !note;
}

function renderRow(row, note, today) {
  const price = row.last;
  row.buy.textContent = price ? priceFormat.format(price.buy) + " TL" : "—";
  row.sell.textContent = price ? priceFormat.format(price.sell) + " TL" : "—";
  row.time.hidden = !price;
  if (price) {
    const date = new Date(price.time);
    row.time.dateTime = price.time;
    row.time.textContent = (dateFormat.format(date) === today ? clockFormat : dateTimeFormat).format(date) + " TSİ";
  }
  if (row.note.textContent !== note) row.note.textContent = note;
  row.note.hidden = !note;
}

function render() {
  const now = Date.now();
  const today = dateFormat.format(now);
  const loading = connectionState === "connecting";
  let nextExpiry = Infinity;
  for (const row of rows) {
    row.current = row.liveUntil > now;
    if (row.current) nextExpiry = Math.min(nextExpiry, row.liveUntil);
    const note = row.last
      ? (row.current ? "Canlı akış" : "Son alınan fiyat")
      : (loading ? "Bağlanıyor…" : "Fiyat şu anda alınamıyor");
    renderRow(row, note, today);
  }
  clearTimeout(expiryTimer);
  if (Number.isFinite(nextExpiry)) expiryTimer = setTimeout(render, Math.max(0, nextExpiry - Date.now()));

  const any = rows.some(row => row.last);
  let message = "";
  if (loading) message = any ? "Harem fiyatları güncelleniyor…" : "Harem fiyatları yükleniyor…";
  else if (!any) message = "Harem fiyatları şu anda alınamıyor.";
  else if (connectionState === "unavailable") message = "Harem fiyatları şu anda alınamıyor. Son fiyatlar gösteriliyor.";
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
  status.dataset.waiting = String(loading);
  renderConverter();
}

amount.addEventListener("input", renderConverter);
unit.addEventListener("change", renderConverter);

function mergeCachedPrices(prices) {
  let changed = false;
  for (const row of rows) {
    const next = prices?.[row.code];
    if (!validPrice(next) || (row.last && Date.parse(next.time) <= Date.parse(row.last.time))) continue;
    row.last = next;
    row.liveUntil = 0; // A cached quote is never a live quote from this connection.
    changed = true;
  }
  return changed;
}
window.addEventListener("storage", event => {
  if (event.key === storageKey && mergeCachedPrices(loadSaved(storageKey))) render();
});
window.addEventListener("pageshow", event => {
  if (event.persisted) { mergeCachedPrices(loadSaved(storageKey)); render(); }
});

function saveHaremPrices() {
  // A tab going into the background may have older or fewer quotes than its peers.
  mergeCachedPrices(loadSaved(storageKey));
  const prices = Object.fromEntries(rows.filter(row => row.last).map(row => [row.code, row.last]));
  if (!Object.keys(prices).length) return;
  savedAt = Date.now();
  try { localStorage.setItem(storageKey, JSON.stringify(prices)); } catch {}
}

function updateHarem(quotes, state) {
  connectionState = state;
  let updated = false;
  for (const row of rows) {
    if (state !== "streaming") row.liveUntil = 0;
    const price = quotes?.[row.code];
    if (!validPrice(price) || (row.last && Date.parse(price.time) < Date.parse(row.last.time))) continue;
    row.last = price;
    row.liveUntil = Date.parse(price.time) + haremMaxAge;
    updated = true;
  }
  if (updated && Date.now() - savedAt >= haremMaxAge) saveHaremPrices();
  render();
}

render();
window.addEventListener("pagehide", saveHaremPrices);
watchHarem(updateHarem);

import("./vendor/number-flow-0.6.2.js").then(() => {
  for (const flow of flows.values()) {
    flow.locales = totalFormat.resolvedOptions().locale;
    flow.format = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    flow.numberSuffix = " TL";
  }
  flowReady = Boolean(customElements.get("number-flow"));
  renderConverter();
}).catch(() => {});
