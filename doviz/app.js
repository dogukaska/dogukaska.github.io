import { number as parseAmount } from "../hesapkitap/amounts.js";
import { haremCurrencyCodes, watchHarem } from "./harem.js?v=2";

const rateRequests = window.dkRateRequests;
const refreshInterval = 60_000;
const maxPriceAge = 45 * 60_000;
const haremMaxAge = 30_000;
const storageKey = "dijital-caki-piyasa-fiyatlari-v1";
const haremStorageKey = "dijital-caki-harem-fiyatlari-v1";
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
const gram = { code: "HAREM_GRAM" };
const otherRows = haremCurrencyCodes.filter(code => !rows.some(row => row.code === code)).map(code => ({ code }));
const allRows = [...rows, gram, ...otherRows];
const amount = document.getElementById("rate-amount");
const unit = document.getElementById("rate-unit");
const cost = document.getElementById("rate-cost");
const value = document.getElementById("rate-value");
const converterNote = document.getElementById("converter-note");
const currencies = new Intl.DisplayNames("tr", { type: "currency" });
const otherRates = document.getElementById("other-rates");
const rateTemplate = document.getElementById("rate-row-template");
for (const { code } of otherRows) {
  const name = currencies.of(code);
  const row = rateTemplate.content.firstElementChild.cloneNode(true);
  row.dataset.rate = code;
  row.querySelector("th span").textContent = name;
  otherRates.append(row);
  unit.add(new Option(`${code} · ${name}`, code));
}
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

function loadSaved(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

const cached = loadSaved(storageKey);
for (const row of rows) {
  if (validPrice(cached?.[row.code])) row.market = cached[row.code];
}
const savedHarem = loadSaved(haremStorageKey);
for (const row of allRows) {
  if (validPrice(savedHarem?.[row.code])) row.harem = savedHarem[row.code];
}
if (!gram.harem) {
  const savedGram = loadSaved("dijital-caki-harem-gram-v1");
  if (validPrice(savedGram)) gram.harem = savedGram;
}

let marketLoading = navigator.onLine, marketFailed = false;
let haremConnecting = navigator.onLine, haremExpiry, haremSavedAt = -Infinity;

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
  const loading = haremConnecting || (rows.includes(row) && marketLoading);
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

function renderRow(row, note, today) {
  const price = row.last;
  row.buy.textContent = price ? priceFormat.format(price.buy) + " TL" : "—";
  row.sell.textContent = price ? priceFormat.format(price.sell) + " TL" : "—";
  row.time.hidden = !price;
  if (price) {
    const date = new Date(price.time);
    const clock = price === row.harem ? streamClockFormat : clockFormat;
    row.time.dateTime = price.time;
    row.time.textContent = (dateFormat.format(date) === today ? clock : dateTimeFormat).format(date) + " TSİ";
  }
  if (row.note.textContent !== note) row.note.textContent = note;
  row.note.hidden = !note;
}

function render() {
  const now = Date.now();
  const today = dateFormat.format(now);
  let nextExpiry = Infinity;
  for (const row of allRows) {
    const liveHarem = row.haremUntil > now;
    const liveMarket = Boolean(row.marketCurrent && now - Date.parse(row.market.time) <= maxPriceAge);
    const useHarem = liveHarem || Boolean(row.harem && !liveMarket &&
      (!row.market || Date.parse(row.harem.time) >= Date.parse(row.market.time)));
    row.last = useHarem ? row.harem : row.market;
    row.current = useHarem ? liveHarem : liveMarket;
    if (liveHarem) nextExpiry = Math.min(nextExpiry, row.haremUntil);

    const hasFallback = rows.includes(row);
    let note = "";
    if (row.last) {
      const freshness = row.current ? (useHarem ? "Canlı akış" : "") : "Son alınan fiyat";
      const source = hasFallback ? (useHarem ? "Harem Altın" : "TurkishLiraRates") : "";
      note = source && freshness ? `${source} · ${freshness}` : source || freshness;
    } else if (!hasFallback || !marketLoading) {
      note = haremConnecting ? "Bağlanıyor…" : "Fiyat şu anda alınamıyor";
    }
    renderRow(row, note, today);
  }
  clearTimeout(haremExpiry);
  if (Number.isFinite(nextExpiry)) haremExpiry = setTimeout(render, Math.max(0, nextExpiry - Date.now()));

  const any = rows.some(row => row.last);
  const liveCount = rows.filter(row => row.haremUntil > now).length;
  const loading = marketLoading && liveCount < rows.length;
  let message = "";
  if (loading) message = any ? "Döviz fiyatları güncelleniyor…" : "Döviz fiyatları yükleniyor…";
  else if (!any) message = "Döviz fiyatları şu anda alınamıyor.";
  else if (marketFailed && liveCount < rows.length) message = liveCount
    ? "Yedek kaynaktan güncelleme alınamadı."
    : "Döviz güncellemesi alınamadı. Son fiyatlar gösteriliyor.";
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
  status.dataset.waiting = String(loading);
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
  marketLoading = true;
  render();
  let updated = false;
  try {
    const payload = await request.result;
    const market = payload?.market;
    if (!navigator.onLine || !market) throw new Error("Fiyat yanıtı alınamadı.");
    const next = {};
    for (const row of rows) {
      const item = Array.isArray(market.currencies) ? market.currencies.find(item => item?.code === row.code) : null;
      const isLatest = validPrice(item) && (!row.market || Date.parse(item.time) >= Date.parse(row.market.time));
      if (isLatest) {
        row.market = { buy: item.buy, sell: item.sell, time: item.time };
        updated = true;
      }
      const age = isLatest ? Date.now() - Date.parse(item.time) : Infinity;
      row.marketCurrent = Boolean(isLatest && item.fresh === true && market.status === "live" &&
        age >= -refreshInterval && age <= maxPriceAge);
      if (row.market) next[row.code] = row.market;
    }
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
  } catch {
    for (const row of rows) row.marketCurrent = false;
  } finally {
    pendingRequest = undefined;
    marketLoading = false;
    marketFailed = !updated;
    render();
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
  for (const row of rows) row.marketCurrent = false;
  marketLoading = false;
  marketFailed = true;
  render();
});
amount.addEventListener("input", renderConverter);
unit.addEventListener("change", renderConverter);

function saveHaremPrices() {
  const prices = Object.fromEntries(allRows.filter(row => row.harem).map(row => [row.code, row.harem]));
  if (!Object.keys(prices).length) return;
  haremSavedAt = Date.now();
  try { localStorage.setItem(haremStorageKey, JSON.stringify(prices)); } catch {}
}

function updateHarem(quotes, state) {
  haremConnecting = state === "connecting";
  let updated = false;
  for (const row of allRows) {
    if (state !== "streaming") row.haremUntil = 0;
    const price = quotes?.[row.code];
    if (!validPrice(price) || (row.harem && Date.parse(price.time) < Date.parse(row.harem.time))) continue;
    row.harem = price;
    row.haremUntil = Date.parse(price.time) + haremMaxAge;
    updated = true;
  }
  if (updated && Date.now() - haremSavedAt >= haremMaxAge) saveHaremPrices();
  render();
}

render();
schedule();
window.addEventListener("pagehide", saveHaremPrices);
watchHarem(updateHarem);
