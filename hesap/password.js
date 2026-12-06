const countCodePoints = password => Array.from(password).length;
const rules = [
  ["En az 12 karakter", value => countCodePoints(value) >= 12],
  ["Büyük ve küçük harf", value => /\p{Ll}/u.test(value) && /\p{Lu}/u.test(value)],
  ["Rakam", value => /\p{N}/u.test(value)],
  ["Özel karakter", value => /[^\p{L}\p{N}\s]/u.test(value)],
];
const labels = ["Zayıf", "Orta", "İyi", "Güçlü"];

export function passwordField(input, button) {
  const mask = input.id + "-eye-mask";
  button.classList.add("password-reveal");
  button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <mask id="${mask}" maskUnits="userSpaceOnUse"><rect width="24" height="24" fill="white" stroke="none"/><path class="eye-slash" d="M2 2l20 20" pathLength="1" stroke="black" stroke-width="5"/></mask>
    <g mask="url(#${mask})"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></g>
    <path class="eye-slash" d="M2 2l20 20" pathLength="1"/>
  </svg>`;
  function expose(show) {
    const label = show ? "Parolayı gizle" : "Parolayı göster";
    input.type = show ? "text" : "password";
    button.dataset.tooltip = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-controls", input.id);
  }
  expose(false);
  button.addEventListener("click", () => expose(input.type === "password"));
  return () => { input.value = ""; expose(false); input.dispatchEvent(new Event("input")); };
}

export function passwordStrength(input, meter, label, list) {
  const segments = document.createElement("span");
  segments.className = "password-segments";
  segments.setAttribute("aria-hidden", "true");
  const bars = Array.from({ length: 4 }, () => document.createElement("span"));
  segments.append(...bars);
  meter.classList.add("visually-hidden");
  meter.after(segments);
  const group = meter.parentElement;
  group.hidden = true;
  const items = rules.map(([rule]) => {
    const item = document.createElement("li");
    item.textContent = rule;
    list.append(item);
    return item;
  });
  input.addEventListener("input", () => {
    const password = input.value;
    const matches = rules.map(([, test]) => test(password));
    const level = !password ? 0 : countCodePoints(password) < 8 ? 1 : Math.max(1, matches.filter(Boolean).length);
    meter.value = level;
    group.hidden = !password;
    bars.forEach((bar, index) => { bar.dataset.filled = String(index < level); });
    segments.dataset.level = String(level);
    label.textContent = !password ? "" : countCodePoints(password) < 8 ? "Çok kısa" : labels[level - 1];
    meter.setAttribute("aria-valuetext", label.textContent);
    list.hidden = !password;
    items.forEach((item, index) => { item.dataset.met = String(matches[index]); });
  });
}
