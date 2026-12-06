export function accountMenu(trigger, menu) {
  const entries = () => [...menu.querySelectorAll("a[href], button:not(:disabled), input[type=radio]:checked:not(:disabled)")];
  function expand(open, focus = false) {
    menu.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (focus) (open ? entries()[0] : trigger)?.focus();
  }

  trigger.addEventListener("click", () => expand(menu.hidden));
  trigger.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    expand(true);
    const targets = entries();
    (event.key === "ArrowUp" ? targets.at(-1) : targets[0])?.focus();
  });
  menu.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); expand(false, true); return; }
    if (event.target.matches("input[type=radio]")) return;
    const targets = entries();
    const index = targets.indexOf(document.activeElement);
    const moves = {
      ArrowDown: () => targets[(index + 1) % targets.length],
      ArrowUp: () => targets[(index + targets.length - 1) % targets.length],
      Home: () => targets[0], End: () => targets.at(-1),
    };
    if (moves[event.key]) { event.preventDefault(); moves[event.key]()?.focus(); }
  });
  document.addEventListener("pointerdown", event => {
    if (!menu.hidden && !menu.contains(event.target) && !trigger.contains(event.target)) expand(false);
  });
  menu.addEventListener("focusout", event => {
    if (event.relatedTarget && !menu.contains(event.relatedTarget) && event.relatedTarget !== trigger) expand(false);
  });
  return expand;
}
