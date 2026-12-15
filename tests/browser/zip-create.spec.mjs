import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { expect } from "@playwright/test";
import { expectControlLayout, widths } from "./control-layout.mjs";
import { test } from "./fixtures.mjs";

const require = createRequire(import.meta.url);
const JSZip = require(resolve(process.env.DK_APPS_ROOT || "..", "pdf-epub/vendor/jszip.min.js"));
const { PDFDocument, PDFName, StandardFonts } = require(resolve(process.env.DK_APPS_ROOT || "..", "belge/vendor/pdf-lib.min.js"));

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
  await page.getByRole("radio", { name: "Arşiv" }).check();
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Arşiv hazır.", { timeout: 15_000 });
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
  await page.getByRole("radio", { name: "Arşiv" }).check();
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.locator("#compress-summary")).toContainText("Arşiv daha küçük olmadı.");
  await expect(page.getByRole("button", { name: "ZIP indir" })).toBeVisible();
  await expect(page.getByRole("button", { name: "TAR.XZ indir" })).toHaveCount(0);
});

test("dosya sıkıştırma iptal edilebilir ve yeniden başlatılabilir", async ({ page }) => {
  // Bu senaryo ZIP işçisinin iptal edilip yeniden çalıştırılmasını ölçer.
  await page.route("**/dosya/arsiv/vendor/libarchive.js", route => route.abort());
  await page.route("**/dosya/sikistir/zip-worker.js?*", route => route.fulfill({
    contentType: "application/javascript", body: "self.onmessage = () => {};",
  }), { times: 1 });
  await page.goto("/dosya/sikistir/");
  await page.getByLabel("Dosya seç").setInputFiles({
    name: "dosya.txt", mimeType: "text/plain", buffer: Buffer.from("örnek"),
  });
  await page.getByRole("radio", { name: "Arşiv" }).check();
  const start = page.getByRole("button", { name: "Sıkıştır", exact: true });
  await start.click();
  await page.getByRole("button", { name: "İptal" }).click();
  await expect(page.getByRole("status")).toHaveText("Sıkıştırma iptal edildi.");
  await expect(page.getByRole("button", { name: "ZIP indir" })).toHaveCount(0);
  await start.click();
  await expect(page.getByRole("status")).toHaveText("Arşiv hazır.");
  await expect(page.getByRole("button", { name: "ZIP indir" })).toBeVisible();
});

test("varsayılan çıktı PDF'i kendi biçiminde indirir ve içerik korunur", async ({ page }) => {
  const doc = await PDFDocument.create();
  doc.setTitle("Türkçe ölçüler");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < 24; i++) {
    const pdfPage = doc.addPage([420, 300]);
    pdfPage.drawText("PDF deneme metni", { font, x: 14, y: 25 });
  }
  doc.getForm().createTextField("ornek").setText("Ölçü");
  const unsigned = Buffer.from(await doc.save({ useObjectStreams: false }));
  doc.catalog.set(PDFName.of("Perms"), doc.context.obj({}));
  const protectedPdf = Buffer.from(await doc.save({ useObjectStreams: false }));
  await page.goto("/dosya/sikistir/");
  await expect(page.getByRole("radio", { name: "Kendi biçiminde" })).toBeChecked();
  await page.getByLabel("Dosya seç").setInputFiles([
    { name: "Ölçüler.pdf", mimeType: "application/pdf", buffer: unsigned },
    { name: "korumalı.pdf", mimeType: "application/pdf", buffer: protectedPdf },
  ]);
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("İndirmeye hazır.");
  const [pdf] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "PDF indir", exact: true }).click(),
  ]);
  const output = await readFile(await pdf.path());
  expect(pdf.suggestedFilename()).toBe("Ölçüler-sikistirilmis.pdf");
  expect(output.length).toBeLessThan(unsigned.length);
  const restored = await PDFDocument.load(output);
  expect(restored.getTitle()).toBe("Türkçe ölçüler");
  expect(restored.getPageCount()).toBe(24);
  expect(restored.getPage(0).getSize()).toEqual({ width: 420, height: 300 });
  expect(restored.getForm().getTextField("ornek").getText()).toBe("Ölçü");

  const [original] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Orijinali indir" }).click(),
  ]);
  expect(original.suggestedFilename()).toBe("korumalı.pdf");
  expect(await readFile(await original.path())).toEqual(protectedPdf);
  await expect(page.getByRole("button", { name: "ZIP indir" })).toHaveCount(0);
});

test("EPUB yeniden paketlenirken içerik ve özgün EPUB başlığı korunur", async ({ page }) => {
  const source = new JSZip();
  source.file("mimetype", "application/epub+zip");
  source.file("META-INF/container.xml", "<container/>", { createFolders: false });
  source.file("OEBPS/ışık.xhtml", "<p>İstanbul’da ışık, yağmur ve çığ.</p>".repeat(3000), { createFolders: false });
  source.file("OEBPS/boş.css", "", { createFolders: false });
  const bytes = await source.generateAsync({ type: "nodebuffer" });
  await page.goto("/dosya/sikistir/");
  await page.getByLabel("Dosya seç").setInputFiles([
    { name: "ışık.epub", mimeType: "application/epub+zip", buffer: bytes },
    { name: "dosya.txt", mimeType: "text/plain", buffer: Buffer.from("Türkçe") },
  ]);
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("İndirmeye hazır.");
  await expect(page.getByText(/Bu biçimde kayıpsız küçültme desteklenmiyor/)).toBeVisible();
  const [epub] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "EPUB indir", exact: true }).click(),
  ]);
  expect(epub.suggestedFilename()).toBe("ışık-sikistirilmis.epub");
  const output = await readFile(await epub.path());
  expect(output.length).toBeLessThan(bytes.length);
  expect(output.readUInt16LE(8)).toBe(0);
  expect(output.readUInt16LE(28)).toBe(0);
  expect(output.toString("ascii", 30, 38)).toBe("mimetype");
  const extracted = await JSZip.loadAsync(output, { checkCRC32: true });
  expect(Object.keys(extracted.files)).toEqual(Object.keys(source.files));
  for (const name of Object.keys(source.files)) {
    expect(await extracted.file(name).async("string")).toBe(await source.file(name).async("string"));
  }
});

test("PNG renk, şeffaflık ve metaveriyi korurken Word aynı uzantıyla küçülür", async ({ page }) => {
  function pngChunk(type, data) {
    const chunk = Buffer.alloc(data.length + 12);
    chunk.writeUInt32BE(data.length);
    chunk.write(type, 4, "ascii");
    data.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)), chunk.length - 4);
    return chunk;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(64, 0);
  header.writeUInt32BE(64, 4);
  header.set([8, 6], 8);
  const pixels = Buffer.alloc(64 * (64 * 4 + 1));
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) pixels.set([30, 60, 90, x % 2 ? 255 : 128], y * 257 + 1 + x * 4);
  }
  const metadata = Buffer.from("Title\0Image");
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", header),
    pngChunk("tEXt", metadata), pngChunk("IDAT", deflateSync(pixels, { level: 0 })), pngChunk("IEND", Buffer.alloc(0)),
  ]);
  const source = new JSZip();
  const document = "<w:p>İstanbul ve ışık</w:p>".repeat(1500);
  source.file("[Content_Types].xml", "<Types/>");
  source.file("_rels/.rels", "<Relationships/>", { createFolders: false });
  source.file("word/document.xml", document, { createFolders: false });
  const docx = await source.generateAsync({ type: "nodebuffer" });

  await page.goto("/dosya/sikistir/");
  await page.getByLabel("Dosya seç").setInputFiles([
    { name: "resim.png", mimeType: "image/png", buffer: png },
    { name: "belge.docx", mimeType: "application/octet-stream", buffer: docx },
  ]);
  await page.getByRole("button", { name: "Sıkıştır", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("İndirmeye hazır.");
  const [image] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "PNG indir", exact: true }).click(),
  ]);
  const reduced = await readFile(await image.path());
  expect(image.suggestedFilename()).toBe("resim-sikistirilmis.png");
  expect(reduced.length).toBeLessThan(png.length);
  const chunks = new Map();
  for (let offset = 8; offset < reduced.length;) {
    const length = reduced.readUInt32BE(offset);
    const end = offset + length + 12;
    expect(crc32(reduced.subarray(offset + 4, end - 4))).toBe(reduced.readUInt32BE(end - 4));
    chunks.set(reduced.toString("ascii", offset + 4, offset + 8), reduced.subarray(offset + 8, end - 4));
    offset = end;
  }
  expect(chunks.get("IHDR")).toEqual(header);
  expect(chunks.get("tEXt")).toEqual(metadata);
  expect(inflateSync(chunks.get("IDAT"))).toEqual(pixels);

  const [word] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "DOCX indir", exact: true }).click(),
  ]);
  expect(word.suggestedFilename()).toBe("belge-sikistirilmis.docx");
  const contents = await readFile(await word.path());
  expect(contents.length).toBeLessThan(docx.length);
  const zip = await JSZip.loadAsync(contents, { checkCRC32: true });
  expect(await zip.file("word/document.xml").async("string")).toBe(document);
});

test("toplu adlandırma önizlemedeki adlarla tek ZIP üretir ve dosyaları değiştirmez", async ({ page }) => {
  await page.goto("/#dosya");
  await page.getByRole("link", { name: /Toplu Dosya Adlandır/ }).click();
  const files = page.getByLabel("Dosya ekle");
  const prefix = page.getByLabel("Dosya adı öneki");
  const run = page.getByRole("button", { name: "ZIP indir" });
  await expect(files).toBeEnabled();
  await expect(run).toBeDisabled();
  const originals = [
    ["IMG_3821.JPG", "Birinci dosya"],
    ["IMG_3821.JPG", "Aynı adlı ikinci dosya"],
    ["çok-uzun-fotoğraf-adı-".repeat(4) + ".png", "Üçüncü dosya"],
    ["uzantısız", ""],
    [".gitignore", "x"],
    ["arşiv.TAR.GZ", "Örnek arşiv içeriği"],
  ];
  await files.setInputFiles(originals.slice(0, 2).map(([name, body]) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(body) })));
  await files.setInputFiles(originals.slice(2).map(([name, body]) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(body) })));
  await prefix.fill("../tatil");
  await expect(run).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("geçerli bir dosya adı");
  await prefix.fill("İzmir tatili");
  const names = ["İzmir tatili-001.JPG", "İzmir tatili-002.JPG", "İzmir tatili-003.png", "İzmir tatili-004", "İzmir tatili-005", "İzmir tatili-006.TAR.GZ"];
  const rows = page.locator("#rename-rows tr");
  await expect(rows.locator("td:first-child")).toHaveText(originals.map(([name]) => name));
  await expect(rows.locator("td:last-child")).toHaveText(names);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    await expectControlLayout(page.locator(".rename-fields"), "label, input", 0);
    await expectControlLayout(page.locator(".rename-fields"), "input", 12);
    await expectControlLayout(page.locator("#rename-form .row"), "button");
    expect(await rows.evaluateAll(all => all.every(row => {
      const boxes = [...row.cells].map(cell => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getBoundingClientRect();
      });
      return boxes[1].left - boxes[0].right >= 8 && boxes[1].right <= row.getBoundingClientRect().right + 1;
    }))).toBe(true);
  }
  const [file] = await Promise.all([page.waitForEvent("download"), run.click()]);
  const archive = await JSZip.loadAsync(await readFile(await file.path()), { checkCRC32: true });
  expect(Object.keys(archive.files)).toEqual(names);
  for (const [index, name] of names.entries()) expect(await archive.file(name).async("string")).toBe(originals[index][1]);
  await expect(page.getByRole("status")).toHaveText("ZIP hazır.");
  await page.getByRole("button", { name: "Listeyi temizle" }).click();
  await expect(run).toBeDisabled();
  await expect(rows).toHaveCount(0);
});

test("uzun ve yinelenen ZIP adları açılabilir uzunlukta kalır", async ({page})=>{
  await page.goto("/");
  const {names,archive}=await page.evaluate(async()=>{
    const {entryNames,archiveName}=await import("/dosya/zip-olustur/names.js?v=2");
    const long="ş".repeat(124)+".tar.gz";
    return {names:entryNames([long,long,"rapor. .","rapor"]),archive:archiveName("ş".repeat(130))};
  });
  expect(new Set(names).size).toBe(4);
  expect(names[1]).toMatch(/ \(2\)\.tar\.gz$/);
  expect(names.slice(2)).toEqual(["rapor","rapor (2)"]);
  expect(archive).toMatch(/\.zip$/);
  for(const name of [...names,archive])expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
});
