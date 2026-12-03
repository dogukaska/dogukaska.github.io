import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { test } from "./fixtures.mjs";

const JSZip = createRequire(import.meta.url)(resolve(process.env.DK_APPS_ROOT || "..", "pdf-epub/vendor/jszip.min.js"));

test("ZIP oluşturma Türkçe adları, yinelenen dosyaları ve boş dosyaları korur", async ({ page }) => {
  await page.goto("/dosya/arsiv/");
  const input = page.getByLabel("Dosya ekle");
  const appModule = "**/dosya/zip-olustur/app.js?*";
  let allowModule;
  const moduleReady = new Promise(resolve => { allowModule = resolve; });
  await page.route(appModule, async route => {
    await moduleReady;
    await route.continue();
  });
  const navigation = page.getByRole("link", { name: "ZIP Oluştur" }).click();
  try {
    await page.waitForURL("**/dosya/zip-olustur/", { waitUntil: "commit" });
    await expect(input).toBeDisabled();
  } finally {
    allowModule();
    await navigation;
  }
  await expect(input).toBeEnabled();
  await input.setInputFiles([
    { name: "fotoğraf.txt", mimeType: "text/plain", buffer: Buffer.from("İlk dosya") },
    { name: "fotoğraf (2).txt", mimeType: "text/plain", buffer: Buffer.from("Özgün ad") },
    { name: "çıkar.txt", mimeType: "text/plain", buffer: Buffer.from("Listeden çıkarılacak") },
  ]);
  await input.setInputFiles([
    { name: "fotoğraf.txt", mimeType: "text/plain", buffer: Buffer.from("İkinci dosya") },
    { name: "boş.txt", mimeType: "text/plain", buffer: Buffer.alloc(0) },
  ]);
  await page.getByRole("button", { name: "çıkar.txt dosyasını kaldır" }).click();
  await expect(page.locator("#zip-list")).toContainText("fotoğraf (3).txt");
  await page.getByLabel("Arşiv adı").fill("Müşteri belgeleri");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "ZIP indir" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("Müşteri belgeleri.zip");
  const zip = await JSZip.loadAsync(await readFile(await download.path()));
  expect(Object.keys(zip.files)).toEqual(["fotoğraf.txt", "fotoğraf (2).txt", "fotoğraf (3).txt", "boş.txt"]);
  expect(await zip.file("fotoğraf.txt").async("string")).toBe("İlk dosya");
  expect(await zip.file("fotoğraf (2).txt").async("string")).toBe("Özgün ad");
  expect(await zip.file("fotoğraf (3).txt").async("string")).toBe("İkinci dosya");
  expect((await zip.file("boş.txt").async("uint8array")).length).toBe(0);
});

test("dosya sıkıştırıcı en küçük kayıpsız arşivi ve ZIP seçeneğini sunar", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Kategoriler", exact: true }).getByRole("link", { name: "Dosya", exact: true }).click();
  await page.getByRole("link", { name: /Dosya Sıkıştırıcı/ }).click();
  await expect(page.getByRole("heading", { name: "Dosya Sıkıştırıcı" })).toBeVisible();
  await page.emulateMedia({ colorScheme: "light" });
  const html = page.locator("html");
  await page.getByRole("button", { name: "Gece modu" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Gündüz modu" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");

  const text = "Özgür'ün Türkçe cümlesi · satır ".repeat(10_000);
  const longName = "şğüöıç".repeat(15) + ".txt";
  const originals = new Map([[longName, text], ["ışık.txt", "İlk"], ["ışık (2).txt", "İkinci"], ["boş.txt", ""]]);
  await page.getByLabel("Dosya seç").setInputFiles([...originals].map(([name, body]) => ({
    name: name === "ışık (2).txt" ? "ışık.txt" : name, mimeType: "text/plain", buffer: Buffer.from(body),
  })));
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Arşiv hazır.");
  await expect(page.locator("#compress-summary")).toContainText("daha küçük");
  const [xz] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "TAR.XZ indir" }).click(),
  ]);
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "ZIP indir" }).click(),
  ]);
  const compressed = await readFile(await xz.path());
  const zipped = await readFile(await zip.path());
  expect(xz.suggestedFilename()).toBe("dosyalar.tar.xz");
  expect(zip.suggestedFilename()).toBe("dosyalar.zip");
  expect(compressed.length).toBeLessThan(zipped.length);
  const archive = await JSZip.loadAsync(zipped, { checkCRC32: true });
  expect(Object.keys(archive.files)).toEqual([...originals.keys()]);
  for (const [name, body] of originals) expect(await archive.file(name).async("string")).toBe(body);

  let allowOpener;
  const openerReady = new Promise(resolve => { allowOpener = resolve; });
  await page.route("**/dosya/arsiv/app.js?*", async route => {
    await openerReady;
    await route.continue();
  });
  const opener = page.getByLabel("Arşiv seç");
  const navigation = page.getByRole("link", { name: "Arşiv Açıcı" }).click();
  try {
    await page.waitForURL("**/dosya/arsiv/", { waitUntil: "commit" });
    await expect(opener).toBeDisabled();
  } finally {
    allowOpener();
    await navigation;
  }
  await expect(opener).toBeEnabled();
  await opener.setInputFiles({
    name: "dosyalar.tar.xz", mimeType: "application/x-xz", buffer: compressed,
  });
  await expect(page.getByRole("status")).toHaveText("4 dosya bulundu.");
  for (const [name, body] of originals) {
    const [restored] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: name + " dosyasını çıkar", exact: true }).click(),
    ]);
    expect(restored.suggestedFilename()).toBe(name);
    expect(await readFile(await restored.path(), "utf8")).toBe(body);
  }
});

test("dosya sıkıştırıcı XZ açılmazsa ZIP sunar ve sıkıştırılamayan dosyanın boyutunu bildirir", async ({ page }) => {
  await page.route("**/dosya/arsiv/vendor/libarchive.js", route => route.abort());
  await page.goto("/dosya/sikistir/");
  await page.getByLabel("Dosya seç").setInputFiles({
    name: "küçük.bin", mimeType: "application/octet-stream", buffer: Buffer.from([1, 2, 3, 4]),
  });
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.locator("#compress-summary")).toContainText("Arşiv daha küçük olmadı.");
  await expect(page.getByRole("button", { name: "ZIP indir" })).toBeVisible();
  await expect(page.getByRole("button", { name: "TAR.XZ indir" })).toHaveCount(0);
});

test("dosya sıkıştırma iptal edilebilir ve yeniden başlatılabilir", async ({ page }) => {
  await page.route("**/dosya/sikistir/zip-worker.js?*", route => route.fulfill({
    contentType: "application/javascript", body: "self.onmessage = () => {};",
  }), { times: 1 });
  await page.goto("/dosya/sikistir/");
  await page.getByLabel("Dosya seç").setInputFiles({
    name: "dosya.txt", mimeType: "text/plain", buffer: Buffer.from("örnek"),
  });
  const start = page.getByRole("button", { name: "Sıkıştır", exact: true });
  await start.click();
  await page.getByRole("button", { name: "İptal" }).click();
  await expect(page.getByRole("status")).toHaveText("Sıkıştırma iptal edildi.");
  await expect(page.getByRole("button", { name: "ZIP indir" })).toHaveCount(0);
  await start.click();
  await expect(page.getByRole("status")).toHaveText("Arşiv hazır.");
});
