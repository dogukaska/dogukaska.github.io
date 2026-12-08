export function glassTabs(track) {
  const buttons = [...track.querySelectorAll("button")];
  let selected = 0;
  let gesture;

  function move(position) {
    track.style.setProperty("--segment-position", position);
  }

  function select(id) {
    selected = buttons.findIndex(button => button.id === id);
    buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === selected)));
    if (!gesture?.dragging) move(selected);
  }

  function activate(index) {
    buttons[index].focus();
    buttons[index].click();
  }

  track.addEventListener("keydown", event => {
    const index = buttons.indexOf(event.target);
    if (index < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = { ArrowLeft: (index + 1) % 2, ArrowRight: (index + 1) % 2, Home: 0, End: 1 }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    activate(target);
  });

  track.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !event.target.closest("button")) return;
    gesture = { id: event.pointerId, start: event.clientX, position: selected, dragging: false };
  });

  track.addEventListener("pointermove", event => {
    if (gesture?.id !== event.pointerId) return;
    const delta = event.clientX - gesture.start;
    if (!gesture.dragging && Math.abs(delta) < 6) return;
    if (!gesture.dragging) {
      track.setPointerCapture(event.pointerId);
      track.dataset.dragging = "";
      gesture.dragging = true;
    }
    const bounds = buttons[0].getBoundingClientRect();
    const position = (event.clientX - bounds.left - bounds.width / 2) / bounds.width;
    gesture.position = Math.max(0, Math.min(1, position));
    move(gesture.position);
  });

  function finish(event) {
    if (gesture?.id !== event.pointerId) return;
    const { dragging, position } = gesture;
    gesture = null;
    delete track.dataset.dragging;
    if (dragging && event.type === "pointerup") activate(Math.round(position));
    move(selected);
  }

  track.addEventListener("pointerup", finish);
  track.addEventListener("pointercancel", finish);
  track.addEventListener("lostpointercapture", event => {
    if (event.target === track) finish(event);
  });
  track.addEventListener("pointerleave", event => { if (!gesture?.dragging) finish(event); });
  return select;
}
