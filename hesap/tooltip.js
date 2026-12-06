// A shared warm window lets nearby hints appear immediately after the first one.
export function tooltips() {
  const bubble = document.createElement("span");
  bubble.className = "dc-tooltip";
  bubble.id = "dc-tooltip";
  bubble.setAttribute("role", "tooltip");
  bubble.hidden = true;
  document.body.append(bubble);
  let timer, observer, target, warmUntil = 0;
  let revealed = false;
  const find = element => element instanceof Element ? element.closest("[data-tooltip]") : null;

  function position() {
    if (!target?.isConnected) { hide(); return; }
    const rect = target.getBoundingClientRect();
    const width = bubble.offsetWidth;
    const above = rect.top > bubble.offsetHeight + 14;
    const x = Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2));
    bubble.style.left = x + "px";
    bubble.style.top = (above ? rect.top - bubble.offsetHeight - 8 : rect.bottom + 8) + "px";
  }

  function hide() {
    clearTimeout(timer);
    observer?.disconnect();
    if (target && revealed) {
      const remaining = (target.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(id => id && id !== bubble.id);
      if (remaining.length) target.setAttribute("aria-describedby", remaining.join(" "));
      else target.removeAttribute("aria-describedby");
      warmUntil = performance.now() + 300;
    }
    target = null;
    revealed = false;
    bubble.hidden = true;
  }

  function show(next, keyboard = false) {
    if (!next || target === next) return;
    hide();
    target = next;
    const instant = keyboard || performance.now() < warmUntil;
    timer = setTimeout(() => {
      if (target !== next || !next.isConnected) return;
      revealed = true;
      (next.closest("dialog[open]") ?? document.body).append(bubble);
      bubble.textContent = next.dataset.tooltip;
      bubble.dataset.instant = String(instant);
      bubble.hidden = false;
      next.setAttribute("aria-describedby", [next.getAttribute("aria-describedby"), bubble.id].filter(Boolean).join(" "));
      position();
      observer = new MutationObserver(() => {
        bubble.textContent = next.dataset.tooltip;
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
          bubble.animate([{ opacity: .65 }, { opacity: 1 }], { duration: 130, easing: "ease-out" });
        }
        position();
      });
      observer.observe(next, { attributes: true, attributeFilter: ["data-tooltip"] });
    }, instant ? 0 : 250);
  }

  document.addEventListener("pointerover", event => {
    if (event.pointerType !== "touch") show(find(event.target));
  });
  document.addEventListener("pointerout", event => {
    if (target && find(event.target) === target && find(event.relatedTarget) !== target && document.activeElement !== target) hide();
  });
  document.addEventListener("focusin", event => {
    const next = find(event.target);
    if (next?.matches(":focus-visible")) show(next, true);
    else if (next !== target) hide();
  });
  document.addEventListener("focusout", event => { if (target === find(event.target)) hide(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
}
