import { hasStoredSession, sessionStorageKey } from "./session.js?v=1";

export function bindPortraits(elements) {
  const hosts = Array.from(elements);
  if (!hosts.length) return;
  let url;
  let currentPhoto;
  let watcher;

  function paint(photo) {
    if (photo === currentPhoto) return;
    currentPhoto = photo;
    if (url) URL.revokeObjectURL(url);
    url = photo ? URL.createObjectURL(photo) : null;
    const nextUrl = url;
    for (const host of hosts) {
      host.querySelector(".dc-profile-photo")?.remove();
      delete host.dataset.photoReady;
      if (!nextUrl) continue;
      const image = new Image();
      image.alt = "";
      image.className = "dc-profile-photo";
      image.addEventListener("load", () => {
        if (url === nextUrl && host.contains(image)) host.dataset.photoReady = "";
      }, { once: true });
      host.append(image);
      image.src = nextUrl;
    }
  }

  function start() {
    if (!hasStoredSession()) { paint(null); return; }
    if (watcher) return;
    watcher = import("./profile.js?v=4")
      .then(({ watchProfile }) => watchProfile(state => paint(state?.profile?.photo ?? null), () => {}))
      .then(result => { if (!result) watcher = null; })
      .catch(() => { watcher = null; });
  }
  window.addEventListener("pageshow", start);
  window.addEventListener("storage", event => {
    if (event.key === sessionStorageKey || event.key === null) start();
  });
  start();
}
