import { available, backups, BackupConflict, connect, currentSession } from "./cloud.js?v=3";

import { readProfileCache, writeProfileCache } from "./profile-cache.js?v=1";

const signal = "dc:profile-change";
const imageTypes = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];

async function fitPhoto(file) {
  if (!imageTypes.includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw Error("10 MB’a kadar JPG, PNG, WebP, AVIF veya GIF seç.");
  }
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    try { await picture.decode(); }
    catch { throw Error("Fotoğraf açılamadı. Başka bir görsel seç."); }
    const ratio = Math.min(1, 512 / Math.max(picture.naturalWidth, picture.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * ratio));
    const context = canvas.getContext("2d", { alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .9));
    if (!photo) throw Error("Fotoğraf hazırlanamadı.");
    return photo;
  } finally { URL.revokeObjectURL(url); }
}

function encode({ name, photo }) {
  return new Blob([JSON.stringify(name), "\n", ...(photo ? [photo] : [])]);
}

async function decode(file) {
  if (!file || file.size > 1024 * 1024) throw Error("Profil dosyası açılamadı.");
  const header = await file.slice(0, 512).text();
  const separator = header.indexOf("\n");
  if (separator < 0) throw Error("Profil dosyası açılamadı.");
  const name = JSON.parse(header.slice(0, separator));
  if (typeof name !== "string" || !name.trim() || Array.from(name).length > 40) throw Error("Profil adı okunamadı.");
  const start = new TextEncoder().encode(header.slice(0, separator + 1)).length;
  return { name, photo: file.size > start ? file.slice(start, file.size, "image/jpeg") : null };
}

export async function watchProfile(changed, failed) {
  let firstCheck = available();
  const client = await connect();
  if (!client) return null;
  let storage;
  let state = null;
  let sequence = 0;
  let hadError = false;
  let activeRefresh;
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(signal) : null;

  async function refresh() {
    const linked = storage;
    if (!linked) return;
    const ticket = ++sequence;
    try {
      const readiness = firstCheck ?? available();
      firstCheck = null;
      if (!await readiness) throw Error("Profil hizmeti şu anda kullanılamıyor.");
      if (ticket !== sequence || linked !== storage) return;
      let head = await linked.head();
      if (ticket !== sequence || linked !== storage) return;
      if (head?.revision === state?.head?.revision && state?.ready) {
        if (hadError) { hadError = false; changed(state); }
        return;
      }
      let profile = null;
      if (head) {
        try {
          profile = head.revision === state.head?.revision && state.profile
            ? state.profile : await decode(await linked.read(head));
        } catch (error) {
          // Another device can replace the head and remove its previous file between these reads.
          const latest = await linked.head();
          if (latest?.revision === head.revision) throw error;
          head = latest;
          profile = head ? await decode(await linked.read(head)) : null;
        }
      }
      if (ticket !== sequence || linked !== storage) return;
      hadError = false;
      state = { ...state, ready: true, head, profile };
      void writeProfileCache(state.userId, state);
      changed(state);
    } catch (error) {
      if (ticket !== sequence || linked !== storage) return;
      hadError = true;
      failed(error);
    }
  }

  function update() {
    if (!storage || activeRefresh) return;
    const request = activeRefresh = refresh();
    void request.finally(() => { if (activeRefresh === request) activeRefresh = null; });
  }

  function sessionChanged(session) {
    const userId = session?.user.id ?? null;
    if (userId === (state?.userId ?? null)) return;
    if (state) void writeProfileCache(state.userId);
    sequence += 1;
    activeRefresh = null;
    hadError = false;
    storage = userId ? backups(client, userId, "profile") : null;
    state = userId ? { userId, ready: false, head: null, profile: null } : null;
    changed(state);
    if (storage) {
      const linked = storage;
      void readProfileCache(userId).then(cached => {
        if (!cached?.profile || storage !== linked || state.ready) return;
        state = { ...state, head: cached.head, profile: cached.profile };
        changed(state);
      });
      // Supabase auth callbacks must return before starting a remote request.
      setTimeout(update, 0);
    }
  }

  async function save({ name, photo }, expected) {
    const linked = storage;
    if (!expected?.ready || !linked || state.userId !== expected.userId) throw Error("Profil için yeniden giriş yap.");
    const value = name.trim();
    if (!value || Array.from(value).length > 40) throw Error("Görünen ad 1–40 karakter olmalı.");
    const prepared = photo && photo !== expected.profile?.photo ? await fitPhoto(photo) : photo;
    if (linked !== storage) throw Error("Hesap değişti. Profili yeniden aç.");
    const profile = { name: value, photo: prepared };
    let head;
    try { head = await linked.save(encode(profile), expected.head); }
    catch (error) {
      if (error instanceof BackupConflict) {
        update();
        throw Error("Profil başka bir cihazda güncellendi. Son sürümü açıp yeniden düzenle.");
      }
      throw error;
    }
    if (linked !== storage) return;
    sequence += 1;
    state = { ...state, head, profile, ready: true };
    void writeProfileCache(state.userId, state);
    changed(state);
    try { localStorage.setItem(signal, head.revision); } catch {}
    channel?.postMessage(head.revision);
  }

  let authReceived = false;
  client.auth.onAuthStateChange((_, session) => {
    authReceived = true;
    sessionChanged(session);
  });
  const session = await currentSession();
  if (!authReceived) sessionChanged(session);
  if (!state) changed(null);
  const refreshChangedProfile = () => { void refresh(); };
  channel?.addEventListener("message", refreshChangedProfile);
  window.addEventListener("focus", update);
  window.addEventListener("pageshow", update);
  window.addEventListener("online", update);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
  setInterval(() => { if (!document.hidden) update(); }, 60000);
  if (!channel) window.addEventListener("storage", event => { if (event.key === signal) refreshChangedProfile(); });
  return { save, refresh };
}
