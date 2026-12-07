// Tarayıcının hazır "Dosya Seç" kutusunu sade bir "dokun ya da sürükle" alanına çevirir.
// Asıl <input type="file"> yerinde kalır; görünmez olarak alanın üstünü kaplar. Böylece dokunma,
// sürükleyip bırakma ve uygulamaların kendi kodu değişmeden çalışır.
(() => {
  const ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M20 15v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4"/></svg>';
  const CSS = `
.fd-zone { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
  min-height: 92px; padding: 14px 12px; border: 1.5px dashed var(--line); border-radius: 12px; background: var(--glass);
  color: var(--ink); text-align: center; transition: border-color .15s, background .15s; }
.fd-zone svg { color: var(--mute); margin-bottom: 2px; }
.fd-zone .fd-main { font-size: .875rem; font-weight: 500; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fd-zone .fd-hint { font-size: .75rem; color: var(--mute); }
.fd-zone.fd-over, .fd-zone:hover { border-color: var(--ink); }
.fd-zone:focus-within { outline: 2px solid var(--ink); outline-offset: 2px; }
.fd-zone.fd-off { opacity: .5; }
.fd-zone > input[type=file] { position: absolute; inset: 0; width: 100%; height: 100%; min-height: 0; margin: 0; padding: 0;
  opacity: 0; cursor: pointer; border: 0; font-size: 0; }
.fd-zone.fd-off > input[type=file] { cursor: default; }`;

  function kind(input) {
    const a = (input.accept || "").toLowerCase()
      .replace(/\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)\b/g, "image")
      .replace(/\.(mp3|wav|m4a|ogg|opus|flac)\b/g, "audio")
      .replace(/\.(mp4|mov|mkv|avi)\b/g, "video");
    if (input.webkitdirectory) return "Klasör";
    if (/pdf/.test(a) && !/image|video|audio/.test(a)) return "PDF";
    if (/image/.test(a) && !/video|audio|pdf/.test(a)) return "Fotoğraf";
    if (/video/.test(a) && !/image/.test(a)) return /audio/.test(a) ? "Video veya ses" : "Video";
    if (/audio/.test(a)) return "Ses";
    if (/csv|xlsx|sheet/.test(a)) return "Tablo";
    if (/zip|rar|7z|tar/.test(a)) return "Arşiv";
    return "Dosya";
  }

  function enhance(input) {
    if (input.dataset.fd || input.hidden || input.closest(".drop, .dropzone, .fd-zone, [data-fd-skip]")
      || /hidden-input|account-photo-input/.test(input.className)) return;
    input.dataset.fd = "1";
    const zone = document.createElement("div");
    zone.className = "fd-zone";
    const main = document.createElement("span");
    main.className = "fd-main";
    const hint = document.createElement("span");
    hint.className = "fd-hint";
    zone.innerHTML = ICON;
    zone.append(main, hint);
    input.replaceWith(zone);
    zone.append(input);
    const k = kind(input);
    const idle = () => {
      main.textContent = "Dokun ya da buraya sürükle";
      hint.textContent = k + (input.multiple ? " · birden fazla seçebilirsin" : "");
    };
    const show = (files) => {
      if (!files || !files.length) return idle();
      main.textContent = files.length > 1 ? files.length + " dosya seçildi" : files[0].name;
      hint.textContent = "Değiştirmek için dokun ya da yeni dosya sürükle";
    };
    idle();
    const sync = () => zone.classList.toggle("fd-off", input.disabled);
    sync();
    new MutationObserver(sync).observe(input, { attributes: true, attributeFilter: ["disabled"] });
    input.addEventListener("dragenter", () => zone.classList.add("fd-over"));
    input.addEventListener("dragleave", () => zone.classList.remove("fd-over"));
    input.addEventListener("drop", () => zone.classList.remove("fd-over"));
    zone._fdShow = show;
    zone._fdIdle = idle;
  }

  // Seçilen adlar, uygulama input'u temizlemeden önce okunur (yakalama aşaması)
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "file" && t.parentElement?._fdShow) t.parentElement._fdShow([...t.files]);
  }, true);

  // form temizlenince seçili dosya adı da silinir
  document.addEventListener("reset", (e) => {
    setTimeout(() => e.target.querySelectorAll?.(".fd-zone").forEach((z) => z._fdIdle?.()), 0);
  }, true);

  function run() {
    if (!document.getElementById("fd-style")) {
      const s = document.createElement("style");
      s.id = "fd-style";
      s.textContent = CSS;
      document.head.append(s);
    }
    document.querySelectorAll('input[type="file"]').forEach(enhance);
    // sonradan eklenen (şablondan gelen) dosya alanları
    new MutationObserver((list) => {
      for (const m of list) for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('input[type="file"]')) enhance(n);
        else n.querySelectorAll?.('input[type="file"]').forEach(enhance);
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
