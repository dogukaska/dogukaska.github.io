import { number as parseAmount } from "../hesapkitap/amounts.js";

const rateRequests = window.dkRateRequests;
const refreshInterval = 60_000;
const maxPriceAge = 45 * 60_000;
const storageKey = "dijital-caki-piyasa-fiyatlari-v1";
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
const dateTimeFormat = new Intl.DateTimeFormat("tr-TR", {
  timeZone: timezone, dateStyle: "short", timeStyle: "short",
});
const dateFormat = new Intl.DateTimeFormat("tr-TR", { timeZone: timezone, dateStyle: "short" });
const status = document.getElementById("rates-status");
const rows = [
  { code: "XAU_GRAM", group: "gold_silver" },
  { code: "USD", group: "currencies" },
  { code: "EUR", group: "currencies" },
  { code: "GBP", group: "currencies" },
];
const amount = document.getElementById("rate-amount");
const unit = document.getElementById("rate-unit");
const cost = document.getElementById("rate-cost");
const value = document.getElementById("rate-value");
const converterNote = document.getElementById("converter-note");
for (const row of rows) {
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

function renderConverter(loading = false) {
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

function render(loading = false, failed = false) {
  const any = rows.some(row => row.last);
  const today = dateFormat.format(Date.now());
  let message = "";
  if (loading) message = any ? "Fiyatlar güncelleniyor…" : "Fiyatlar yükleniyor…";
  else if (!any) message = "Fiyatlar şu anda alınamıyor.";
  else if (failed) message = "Güncelleme alınamadı. Son fiyatlar gösteriliyor.";
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
  status.dataset.waiting = String(loading);
  for (const row of rows) {
    const price = row.last;
    row.buy.textContent = price ? priceFormat.format(price.buy) + " TL" : "—";
    row.sell.textContent = price ? priceFormat.format(price.sell) + " TL" : "—";
    row.time.hidden = !price;
    if (price) {
      const date = new Date(price.time);
      row.time.dateTime = price.time;
      row.time.textContent = (dateFormat.format(date) === today ? clockFormat : dateTimeFormat).format(date) + " TSİ";
    }
    const note = price ? (row.current ? "" : "Son alınan fiyat") : any ? "Fiyat şu anda alınamıyor" : "";
    if (row.note.textContent !== note) row.note.textContent = note;
    row.note.hidden = !note;
  }
  renderConverter(loading);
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
      const group = market?.[row.group];
      const item = Array.isArray(group) ? group.find(item => item?.code === row.code) : null;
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
amount.addEventListener("input", () => renderConverter(Boolean(pendingRequest)));
unit.addEventListener("change", () => renderConverter(Boolean(pendingRequest)));
render(navigator.onLine);
schedule();
