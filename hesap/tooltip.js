const delay = 250;
const skipWindow = 300;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function tooltips() {
  const bubble = document.createElement("span");
  bubble.className = "dc-tooltip";
  bubble.id = "dc-tooltip";
  bubble.role = "tooltip";
  bubble.hidden = true;
  document.body.append(bubble);

  let timer, closeTimer, observer, target, pinned, warmUntil = 0;
  const find = element => element instanceof Element ? element.closest("[data-tooltip]") : null;
  const overBubble = element => element instanceof Node && bubble.contains(element);

  function position() {
    if (!target?.isConnected) { hide(); return; }
    const rect = target.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = bubble;
    const gap = 6, margin = 8;
    const centeredX = rect.left + (rect.width - width) / 2;
    const centeredY = rect.top + (rect.height - height) / 2;
    const positions = {
      top: [centeredX, rect.top - height - gap],
      bottom: [centeredX, rect.bottom + gap],
      left: [rect.left - width - gap, centeredY],
      right: [rect.right + gap, centeredY],
    };
    const side = target.dataset.tooltipSide;
    const fits = candidate => {
      const [x, y] = positions[candidate];
      return candidate === "left" || candidate === "right"
        ? x >= margin && x + width <= innerWidth - margin
        : y >= margin && y + height <= innerHeight - margin;
    };
    const placement = [side, "top", "bottom"].find(candidate => Object.hasOwn(positions, candidate) && fits(candidate)) ?? "top";
    const [x, y] = positions[placement];
    bubble.style.left = Math.max(margin, Math.min(innerWidth - width - margin, x)) + "px";
    bubble.style.top = Math.max(margin, Math.min(innerHeight - height - margin, y)) + "px";
  }

  function hide() {
    clearTimeout(timer);
    clearTimeout(closeTimer);
    observer?.disconnect();
    if (target && !bubble.hidden) {
      const remaining = (target.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(id => id && id !== bubble.id);
      if (remaining.length) target.setAttribute("aria-describedby", remaining.join(" "));
      else target.removeAttribute("aria-describedby");
      warmUntil = performance.now() + skipWindow;
    }
    target = pinned = null;
    bubble.hidden = true;
  }

  function paintText(animate = false) {
    const text = target.dataset.tooltip;
    const previous = bubble.querySelector(".dc-tooltip-text");
    if (previous?.textContent === text) return;
    if (!text) { hide(); return; }
    const start = bubble.getBoundingClientRect();
    if (previous) for (const animation of bubble.getAnimations({ subtree: true })) animation.cancel();
    const line = document.createElement("span");
    line.className = "dc-tooltip-text";
    line.textContent = text;
    bubble.replaceChildren(line);
    position();
    if (!animate || !previous || reducedMotion.matches) return;

    const end = bubble.getBoundingClientRect();
    previous.classList.add("dc-tooltip-outgoing");
    previous.setAttribute("aria-hidden", "true");
    bubble.append(previous);
    previous.animate([
      { opacity: 1 }, { opacity: 0, transform: "translateY(-3px)", filter: "blur(2px)" },
    ], { duration: 120, easing: "ease-out" }).finished.then(() => previous.remove(), () => previous.remove());
    line.animate([
      { opacity: 0, transform: "translateY(3px)", filter: "blur(3px)" }, { opacity: 1 },
    ], { duration: 170, easing: "ease-out" });
    bubble.animate([
      { width: start.width + "px", height: start.height + "px", left: start.left + "px", top: start.top + "px" },
      { width: end.width + "px", height: end.height + "px", left: end.left + "px", top: end.top + "px" },
    ], { duration: 210, easing: "cubic-bezier(.22, .8, .28, 1)" });
  }

  function show(next, immediate = false) {
    if (!next?.dataset.tooltip || (target === next && (!immediate || !bubble.hidden))) return;
    hide();
    target = next;
    const instant = immediate || performance.now() < warmUntil;
    function reveal() {
      if (target !== next || !next.isConnected) return;
      (next.closest("dialog[open]") ?? document.body).append(bubble);
      bubble.replaceChildren();
      bubble.dataset.instant = String(instant);
      bubble.hidden = false;
      next.setAttribute("aria-describedby", [next.getAttribute("aria-describedby"), bubble.id].filter(Boolean).join(" "));
      paintText();
      observer = new MutationObserver(() => paintText(true));
      observer.observe(next, { attributes: true, attributeFilter: ["data-tooltip"] });
    }
    if (instant) reveal();
    else timer = setTimeout(reveal, delay);
  }

  function closeSoon() {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(hide, 110);
  }

  document.addEventListener("pointerover", event => {
    if (event.pointerType === "touch") return;
    const next = find(event.target);
    if (next) { clearTimeout(closeTimer); show(next); }
  });
  document.addEventListener("pointerout", event => {
    if (target && find(event.target) === target && find(event.relatedTarget) !== target && !overBubble(event.relatedTarget)
      && !pinned && !target.matches(":focus-visible")) closeSoon();
  });
  bubble.addEventListener("pointerenter", () => clearTimeout(closeTimer));
  bubble.addEventListener("pointerleave", event => {
    if (target && !pinned && find(event.relatedTarget) !== target && !target.matches(":focus-visible")) closeSoon();
  });
  document.addEventListener("focusin", event => {
    const next = find(event.target);
    if (next?.matches(":focus-visible")) show(next, true);
    else if (next !== target) hide();
  });
  document.addEventListener("focusout", event => { if (target === find(event.target)) hide(); });
  document.addEventListener("click", event => {
    const next = find(event.target);
    if (next?.hasAttribute("data-tooltip-toggle")) {
      if (pinned === next) hide();
      else { show(next, true); pinned = next; clearTimeout(closeTimer); }
    } else if (!overBubble(event.target)) hide();
  });
  document.addEventListener("keydown", event => { if (event.key === "Escape") hide(); });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
}
