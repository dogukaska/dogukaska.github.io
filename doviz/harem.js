const stream = "wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket";
const quoteDate = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2})$/;
const initialRetry = 1_500;

export function watchHarem(update) {
  let socket, reconnectTimer, idleTimer;
  let retryDelay = initialRetry;
  const active = () => navigator.onLine && !document.hidden;

  function disconnect() {
    clearTimeout(reconnectTimer);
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
    idleTimer = setTimeout(reconnect, 12_000);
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
        const gram = packet[1]?.data?.KULCEALTIN;
        const match = typeof gram?.tarih === "string" && gram.tarih.match(quoteDate);
        if (!match || !Number.isFinite(gram.alis) || !Number.isFinite(gram.satis) ||
            gram.alis <= 0 || gram.satis < gram.alis) return;
        const [, day, month, year, clock] = match;
        const time = `${year}-${month}-${day}T${clock}+03:00`;
        retryDelay = initialRetry;
        update({ buy: gram.alis, sell: gram.satis, time }, "streaming");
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
