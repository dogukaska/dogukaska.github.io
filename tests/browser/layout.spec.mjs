import { expect } from "@playwright/test";
import { test } from "./fixtures.mjs";

for (const [width, colorScheme] of [[320, "light"], [393, "dark"], [430, "dark"], [768, "light"]]) {
  test(`katalog ve araçlarda kutular ${width} px genişlikte çakışmaz`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.goto("/");
    const entries = await page.evaluate(async () => {
      const { CATEGORIES } = await import("/apps.js");
      return ["/", ...new Set(CATEGORIES.flatMap(({ apps }) => apps.map(({ url }) => url))), "/metin-veri/", "/nask/"];
    });
    const problems = [];

    for (const route of entries) {
      await test.step(route, async () => {
        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        if (!response?.ok()) {
          problems.push(`${route} HTTP ${response?.status()}`);
          return;
        }
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(resolve));
        });
        const problemsOnPage = await page.evaluate(() => {
          const root = document.documentElement;
          const issues = [];
          if (root.scrollWidth > root.clientWidth + 1) {
            issues.push(`yatay taşma ${root.scrollWidth} / ${root.clientWidth}`);
          }
          const footer = document.querySelector(".catalog-footer-content");
          if (footer) {
            const note = footer.querySelector("p");
            const links = footer.querySelector(".dc-footer-links");
            const noteBox = note.getBoundingClientRect();
            const linkBox = links.getBoundingClientRect();
            const right = footer.getBoundingClientRect().right;
            const gap = Math.max(linkBox.left - noteBox.right, linkBox.top - noteBox.bottom);
            if (noteBox.right > right + 1 || linkBox.right > right + 1 || gap < 5) {
              issues.push("Alt bilgi metni ve bağlantıları çakışıyor veya taşıyor");
            }
            const linkRows = [...links.querySelectorAll("a")].map(a => a.getBoundingClientRect());
            if (linkRows.length !== 3 || linkRows.some(box => Math.abs(box.top - linkRows[0].top) > 1)) {
              issues.push("Alt bilgi bağlantıları tek satıra sığmıyor");
            }
          }
          // Dirav’s floating navigation can cross a row as the document scrolls.
          // Its touch targets and access to the row are checked separately below.
          const diravTabs = document.querySelector("#savings-tabs.page-tabs");
          const visible = Array.from(document.querySelectorAll("input, select, textarea, button, [role=button]"))
            .map((element) => ({ element, box: element.getBoundingClientRect() }))
            .filter(({ element, box }) => box.width >= 4 && box.height >= 4
              && !element.closest("[inert], [aria-hidden=true]")
              && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            .map(entry => ({ ...entry, inTabs: diravTabs?.contains(entry.element) ?? false }));
          const name = ({ element }) => element.id || element.name || element.getAttribute("aria-label")
            || element.textContent.trim() || element.tagName.toLowerCase();
          for (const [index, first] of visible.entries()) {
            for (const second of visible.slice(index + 1)) {
              if (first.inTabs !== second.inTabs) {
                const other = first.inTabs ? second.element : first.element;
                if (other.closest("#holdings")) continue;
              }
              if (first.element.contains(second.element) || second.element.contains(first.element)) continue;
              const horizontal = Math.min(first.box.right, second.box.right) - Math.max(first.box.left, second.box.left);
              const vertical = Math.min(first.box.bottom, second.box.bottom) - Math.max(first.box.top, second.box.top);
              if (horizontal > 2 && vertical > 2) {
                issues.push(`${name(first)} / ${name(second)} ${Math.round(horizontal)}×${Math.round(vertical)} px`);
              }
            }
          }
          return issues;
        });
        problems.push(...problemsOnPage.map((problem) => `${route} ${problem}`));
      });
    }
    expect(problems).toEqual([]);
  });
}

test("Dirav’da sabit alt menü varlık ayrıntılarına erişimi engellemez", async ({ page }) => {
  for (const width of [320, 393, 430, 1280]) {
    await test.step(`${width} px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/dirav/");
      const tabs = page.locator("#savings-tabs");
      const ethereum = page.getByRole("button", { name: "Ethereum ayrıntıları", exact: true });
      await expect(tabs).toBeVisible();
      await ethereum.evaluate(button => button.scrollIntoView({ block: "center" }));
      const row = await ethereum.boundingBox();
      const menu = await tabs.boundingBox();
      expect(row.y + row.height).toBeLessThan(menu.y);
      await ethereum.click();
      await expect(page.getByRole("dialog", { name: "Ethereum", exact: true })).toBeVisible();
    });
  }
});
