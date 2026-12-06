const countCodePoints = password => Array.from(password).length;
const rules = [
  ["En az 12 karakter", value => countCodePoints(value) >= 12],
  ["Büyük ve küçük harf", value => /\p{Ll}/u.test(value) && /\p{Lu}/u.test(value)],
  ["Rakam", value => /\p{N}/u.test(value)],
  ["Özel karakter", value => /[^\p{L}\p{N}\s]/u.test(value)],
];
const labels = ["Zayıf", "Orta", "İyi", "Güçlü"];

export function passwordField(input, button) {
  function expose(show) {
    const label = show ? "Parolayı gizle" : "Parolayı göster";
    input.type = show ? "text" : "password";
    button.textContent = label;
    button.dataset.tooltip = label;
    button.setAttribute("aria-pressed", String(show));
  }
  button.addEventListener("click", () => expose(input.type === "password"));
  return () => { input.value = ""; expose(false); input.dispatchEvent(new Event("input")); };
}

export function passwordStrength(input, meter, label, list) {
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
    label.textContent = !password ? "" : countCodePoints(password) < 8 ? "Çok kısa" : labels[level - 1];
    list.hidden = !password;
    items.forEach((item, index) => { item.dataset.met = String(matches[index]); });
  });
}
