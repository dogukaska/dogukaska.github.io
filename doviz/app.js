import { number as parseAmount } from "../hesapkitap/amounts.js";
import { watchHarem } from "./harem.js?v=1";

const rateRequests = window.dkRateRequests;
const refreshInterval = 60_000;
const maxPriceAge = 45 * 60_000;
const haremMaxAge = 30_000;
const storageKey = "dijital-caki-piyasa-fiyatlari-v1";
const haremStorageKey = "dijital-caki-harem-gram-v1";
const timezone = "Europe/Istanbul";
const priceFormat = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2, maximumFractionDigits: 4,
});
const totalFormat = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const clockFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, timeStyle: "short",
});
const streamClockFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, timeStyle: "medium",
});
const dateTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, dateStyle: "short", timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat("tr-TR", { timeZone: timezone, dateStyle: "short" });
const status = document.getElementById("rates-status");
const rows = ["USD", "EUR", "GBP"].map(code => ({ code }));
const harem = { code: "HAREM_GRAM", current: false, waiting: false };
const allRows = [...rows, harem];
const amount = document.getElementById("rate-amount");
const unit = document.getElementById("rate-unit");
const cost = document.getElementById("rate-cost");
const value = document.getElementById("rate-value");
const converterNote = document.getElementById("converter-note");
for (const row of allRows) {
  const el = document.querySelector(`[data-rate="${row.code}"]`);
  row.buy = el.querySelector('[data-price="buy"]');
  row.sell = el.querySelector('[data-price="sell"]');
  row.time = el.querySelector("time");
  row.note = el.querySelector(".rate-note");
}

function validPrice(item) {
  const time = typeof item?.time === "string" ? Date.parse(item.time) : NaN;
  return Number.isFinite(time) && time <= Date.now() + refreshInterval &&
    Number.isFinite(item.buy) && item.buy > 0 && Number.isFinite(item.sell) && item.sell >= item.buy;
}

let cached = {};
try { cached = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch {}
for (const row of rows) {
  if (validPrice(cached[row.code])) row.last = cached[row.code];
}
try {
  const saved = JSON.parse(localStorage.getItem(haremStorageKey));
  if (validPrice(saved)) harem.last = saved;
} catch {}

function renderConverter() {
  const input = amount.value.trim();
  let quantity = NaN;
  if (input) {
    try {
      const parsed = parseAmount(input);
      if (parsed >= 0) quantity = parsed;
    } catch {}
  }
  const row = allRows.find(row => row.code === unit.value);
  const loading = row === harem ? harem.waiting : Boolean(pendingRequest);
  const quote = row?.last;
  const costAmount = quantity * quote?.sell;
  const valueAmount = quantity * quote?.buy;
  const canConvert = Number.isFinite(costAmount) && Number.isFinite(valueAmount);
  cost.value = canConvert ? totalFormat.format(costAmount) + " TL" : "—";
  value.value = canConvert ? totalFormat.format(valueAmount) + " TL" : "—";
  let note = "";
  if (input && !Number.isFinite(quantity)) note = "Geçerli bir miktar gir.";
  else if (input && !quote && !loading) note = "Hesaplama için fiyat alınamadı.";
  else if (input && quote && !canConvert) note = "Daha küçük bir miktar gir.";
  else if (canConvert && !row.current) note = "Son alınan fiyatla hesaplandı.";
  if (converterNote.textContent !== note) converterNote.textContent = note;
  converterNote.hidden = !note;
}

function renderRow(row, note, today = dateFormat.format(Date.now())) {
  const price = row.last;
  row.buy.textContent = price ? priceFormat.format(price.buy) + " TL" : "—";
  row.sell.textContent = price ? priceFormat.format(price.sell) + " TL" : "—";
  row.time.hidden = !price;
  if (price) {
    const date = new Date(price.time);
    const clock = row === harem ? streamClockFormat : clockFormat;
    row.time.dateTime = price.time;
    row.time.textContent = (dateFormat.format(date) === today ? clock : dateTimeFormat).format(date) + " TSİ";
  }
  if (row.note.textContent !== note) row.note.textContent = note;
  row.note.hidden = !note;
}

function render(loading = false, failed = false) {
  const any = rows.some(row => row.last);
  const today = dateFormat.format(Date.now());
  let message = "";
  if (loading) message = any ? "Döviz fiyatları güncelleniyor…" : "Döviz fiyatları yükleniyor…";
  else if (!any) message = "Döviz fiyatları şu anda alınamıyor.";
  else if (failed) message = "Döviz güncellemesi alınamadı. Son fiyatlar gösteriliyor.";
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
  status.dataset.waiting = String(loading);
  for (const row of rows) {
    const note = row.last ? (row.current ? "" : "Son alınan fiyat") : any ? "Fiyat şu anda alınamıyor" : "";
    renderRow(row, note, today);
  }
  renderConverter();
}

let timer, lastAttempt = -Infinity, pendingRequest;
let initialRequest = rateRequests.initial;

function schedule() {
  clearTimeout(timer);
  if (document.hidden || !navigator.onLine || pendingRequest) return;
  const remaining = refreshInterval - (Date.now() - lastAttempt);
  if (remaining <= 0) refresh();
  else timer = setTimeout(refresh, remaining);
}

async function refresh() {
  if (document.hidden || !navigator.onLine || pendingRequest) return;
  const request = pendingRequest = initialRequest ?? rateRequests.start();
  initialRequest = undefined;
  lastAttempt = request.startedAt;
  render(true);
  let updated = false;
  try {
    const payload = await request.result;
    const market = payload?.market;
    if (!navigator.onLine || !market) throw new Error("Fiyat yanıtı alınamadı.");
    const next = {};
    for (const row of rows) {
      const item = Array.isArray(market.currencies) ? market.currencies.find(item => item?.code === row.code) : null;
      const isLatest = validPrice(item) && (!row.last || Date.parse(item.time) >= Date.parse(row.last.time));
      if (isLatest) {
        row.last = { buy: item.buy, sell: item.sell, time: item.time };
        updated = true;
      }
      const age = isLatest ? Date.now() - Date.parse(item.time) : Infinity;
      row.current = Boolean(isLatest && item.fresh === true && market.status === "live" &&
        age >= -refreshInterval && age <= maxPriceAge);
      if (row.last) next[row.code] = row.last;
    }
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
  } catch {
    for (const row of rows) row.current = false;
  } finally {
    pendingRequest = undefined;
    render(false, !updated);
    schedule();
  }
}

document.addEventListener("visibilitychange", schedule);
window.addEventListener("pageshow", schedule);
window.addEventListener("online", () => {
  lastAttempt = -Infinity;
  schedule();
});
window.addEventListener("offline", () => {
  clearTimeout(timer);
  pendingRequest?.cancel();
  initialRequest?.cancel();
  initialRequest = undefined;
  for (const row of rows) row.current = false;
  render(false, true);
});
amount.addEventListener("input", renderConverter);
unit.addEventListener("change", renderConverter);

let haremExpiry, haremSavedAt = -Infinity;
function saveHaremPrice() {
  if (!harem.last) return;
  haremSavedAt = Date.now();
  try { localStorage.setItem(haremStorageKey, JSON.stringify(harem.last)); } catch {}
}

function updateHarem(quote, state) {
  if (quote) {
    if (!validPrice(quote) || (harem.last && Date.parse(quote.time) < Date.parse(harem.last.time))) return;
    harem.last = quote;
    if (Date.now() - haremSavedAt >= haremMaxAge) saveHaremPrice();
  }
  clearTimeout(haremExpiry);
  const remaining = Date.parse(harem.last?.time) + haremMaxAge - Date.now();
  harem.current = state === "streaming" && remaining > 0;
  harem.waiting = state === "connecting";
  if (harem.current) haremExpiry = setTimeout(() => updateHarem(null, "stale"), remaining);
  const note = harem.current ? "Canlı akış" : harem.last ? "Son alınan fiyat" :
    harem.waiting ? "Bağlanıyor…" : "Fiyat şu anda alınamıyor";
  renderRow(harem, note);
  if (unit.value === harem.code) renderConverter();
}

render(navigator.onLine);
schedule();
window.addEventListener("pagehide", saveHaremPrice);
watchHarem(updateHarem);
