import { expect } from "@playwright/test";

export const widths = [320, 393, 430, 1100];

export async function expectControlLayout(group, selector, gap = 4) {
  await expect(group).toBeVisible();
  const issues = await group.evaluate((parent, { selector, gap }) => {
    const bounds = parent.getBoundingClientRect();
    const root = document.documentElement;
    const controls = [...parent.querySelectorAll(selector)]
      .map(element => ({ name: element.id || element.textContent.trim(), box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width && box.height);
    const issues = [];
    if (!controls.length) issues.push("Görünür kontrol bulunamadı.");
    if (root.scrollWidth > root.clientWidth + 1) issues.push("Yatay taşma var.");
    for (const [index, { name, box }] of controls.entries()) {
      if (box.left < bounds.left - 1 || box.right > bounds.right + 1) issues.push(name + " kapsayıcıdan taşıyor.");
      for (const other of controls.slice(index + 1)) {
        const x = Math.max(box.left - other.box.right, other.box.left - box.right);
        const y = Math.max(box.top - other.box.bottom, other.box.top - box.bottom);
        if (x < gap - 1 && y < gap - 1) issues.push(name + " / " + other.name + " arasında boşluk yetersiz.");
      }
    }
    return issues;
  }, { selector, gap });
  expect(issues).toEqual([]);
}
