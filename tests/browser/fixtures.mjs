import { expect, test as base } from "@playwright/test";
import { projectUrl } from "../../hesap/config.js";

export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.context().route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (url.origin === baseURL) return route.continue();
      if (url.origin === projectUrl && (
        url.pathname === "/rest/v1/rpc/dc_backup_ready"
        || (url.pathname === "/rest/v1/dc_backup_heads" && url.searchParams.get("limit") === "0")
      )) {
        // Model an unavailable account backend without a synthetic CORS error.
        const headers = {
          "access-control-allow-origin": baseURL,
          "access-control-allow-headers": "apikey",
          "access-control-allow-methods": "GET, OPTIONS",
        };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        return route.fulfill({
          status: 503, headers, json: { message: "Account backend is disabled in browser tests." },
        });
      }
      return route.abort();
    });
    await use(page);
    expect(errors, "Tarayıcıda yakalanmamış hata").toEqual([]);
  },
});

export async function download(page, selector) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(selector).click(),
  ]);
  return file.path();
}
