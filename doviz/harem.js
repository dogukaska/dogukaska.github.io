const stream = "wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket";
const quoteDate = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2})$/;
const initialRetry = 1_500;

export const haremCurrencyCodes = Object.freeze([
  "USD", "EUR", "GBP", "CHF", "AUD", "CAD", "SAR", "JPY",
  "JOD", "OMR", "KWD", "ILS", "MAD", "SEK", "DKK", "NOK",
]);

const symbols = [
  ...haremCurrencyCodes.map(code => [code, `${code}TRY`]),
  ["HAREM_GRAM", "KULCEALTIN"],
];

function quoteNumber(value) {
  return typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : value;
}

function readQuote(quote) {
  const match = typeof quote?.tarih === "string" && quote.tarih.match(quoteDate);
  if (!match) return;
  const buy = quoteNumber(quote.alis);
  const sell = quoteNumber(quote.satis);
  if (!Number.isFinite(buy) || !Number.isFinite(sell) || buy <= 0 || sell < buy) return;
  const [, day, month, year, clock] = match;
  const stamp = `${year}-${month}-${day}T${clock}`;
  const calendarDate = new Date(`${stamp}Z`);
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 19) !== stamp) return;
  return { buy, sell, time: `${stamp}+03:00` };
}

export function watchHarem(update) {
  let socket, reconnectTimer, firstPriceTimer, idleTimer;
  let retryDelay = initialRetry;
  const active = () => navigator.onLine && !document.hidden;

  function disconnect() {
    clearTimeout(reconnectTimer);
    clearTimeout(firstPriceTimer);
    clearTimeout(idleTimer);
    const previous = socket;
    socket = null;
    previous?.close();
  }

  function reconnect() {
    disconnect();
    update(null, "unavailable");
    if (!active()) return;
    reconnectTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30_000);
  }

  function connect() {
    if (socket || !active()) return;
    update(null, "connecting");
    const connection = socket = new WebSocket(stream);
    firstPriceTimer = setTimeout(reconnect, 12_000);
    connection.addEventListener("close", () => {
      if (socket === connection) reconnect();
    });
    connection.addEventListener("message", ({ data }) => {
      if (socket !== connection || typeof data !== "string") return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(reconnect, 55_000);

      // Engine.IO 4: open, ping, and a Socket.IO event on the default namespace.
      if (data.startsWith("0")) connection.send("40");
      else if (data === "2") connection.send("3");
      else if (data.startsWith("42")) {
        let packet;
        try { packet = JSON.parse(data.slice(2)); } catch { return; }
        if (!Array.isArray(packet) || packet[0] !== "price_changed") return;
        const prices = packet[1]?.data;
        if (!prices) return;
        const quotes = {};
        for (const [code, symbol] of symbols) {
          const quote = readQuote(prices[symbol]);
          if (quote) quotes[code] = quote;
        }
        if (!Object.keys(quotes).length) return;
        clearTimeout(firstPriceTimer);
        retryDelay = initialRetry;
        update(quotes, "streaming");
      }
    });
  }

  function sync() {
    if (!active()) {
      disconnect();
      update(null, "unavailable");
    } else if (!socket) {
      clearTimeout(reconnectTimer);
      retryDelay = initialRetry;
      connect();
    }
  }

  document.addEventListener("visibilitychange", sync);
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  window.addEventListener("pageshow", sync);
  window.addEventListener("pagehide", disconnect);
  sync();
}
