import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { expectControlLayout, widths } from "./control-layout.mjs";
import { download, test } from "./fixtures.mjs";

async function openCategory(page, name) {
  const back = page.locator("#category-back");
  if (await back.isVisible()) await back.click();
  const picker = page.getByRole("navigation", { name: "Kategoriler", exact: true });
  await picker.getByRole("link", { name, exact: true }).click();
  return page.getByRole("region", { name, exact: true });
}

test("oturum beklenirken üyelik ekranı görünmez", async ({ page }) => {
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      export const available = async () => true;
      export const backups = () => ({ head: async () => null });
      export const connect = async () => ({ auth: { onAuthStateChange() {} } });
      const pending = new Promise(resolve => {
        window.releaseAccountSession = () => resolve({ user: { id: "test", email: "test@example.test" } });
      });
      export const currentSession = () => pending;
    `,
  }));
  await page.goto("/hesap/#uye-ol");
  await page.waitForFunction(() => typeof window.releaseAccountSession === "function");
  await expect(page.getByRole("status").first()).toHaveText("Oturum kontrol ediliyor…");
  await expect(page.locator("#auth-modes")).toBeHidden();
  await expect(page.locator("#signup")).toBeHidden();
  await expect(page.locator("#login")).toBeHidden();
  await page.evaluate(() => window.releaseAccountSession());
  await expect(page.locator("#account-details")).toBeVisible();
  await expect(page.locator("#account-email")).toHaveText("test@example.test");
  await expect(page.locator("#signup")).toBeHidden();
});

test("anasayfa hesabım simgesi profil fotoğrafını ve çıkışı izler", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sb-fipnkknquezczlohssms-auth-token", "{}"));
  await page.route("**/hesap/profile.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGM0KF7LAANMDEgANwcAQicBWIH2ijEAAAAASUVORK5CYII=";
      const photo = new Blob([Uint8Array.from(atob(png), character => character.charCodeAt(0))], { type: "image/png" });
      export async function watchProfile(changed) {
        changed({ profile: { photo } });
        window.endPortraitSession = () => changed(null);
        return { refresh() {} };
      }
    `,
  }));
  await page.goto("/");
  const account = page.getByRole("link", { name: "Hesabım" });
  const photo = account.locator("img");
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate(image => image.naturalWidth)).toBe(4);
  await expect(account.locator("svg")).toBeHidden();
  await page.evaluate(() => window.endPortraitSession());
  await expect(photo).toBeHidden();
  await expect(account.locator("svg")).toBeVisible();
});

test("Yönetim kategorisi yalnızca Supabase’in onayladığı oturumda açılır", async ({ page }) => {
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      export const available = async () => false;
      export const backups = () => ({});
      const listeners = new Set();
      let session = { user: { id: "member" } };
      export const currentSession = async () => session;
      window.pendingAdminChecks = [];
      window.switchCatalogUser = id => {
        session = id && { user: { id } };
        for (const listener of listeners) listener("SIGNED_IN", session);
      };
      export const connect = async () => ({
        auth: { onAuthStateChange(listener) { listeners.add(listener); } },
        rpc(name) {
          if (name !== "dc_is_catalog_admin") throw Error("Yetki denetimi bekleniyordu");
          return { abortSignal: () => new Promise(resolve => window.pendingAdminChecks.push(resolve)) };
        },
      });
    `,
  }));
  await page.goto("/#yonetim");
  const tile = page.getByRole("link", { name: "Yönetim", exact: true });
  const category = page.getByRole("region", { name: "Yönetim", exact: true });
  await expect(tile).toHaveCount(0);
  await expect(category).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("sb-fipnkknquezczlohssms-auth-token", "{}"));
  await page.reload();
  await page.waitForFunction(() => window.pendingAdminChecks?.length === 1);
  await page.evaluate(() => window.pendingAdminChecks.shift()({ data: false }));
  await expect(tile).toHaveCount(0);

  await page.evaluate(() => window.switchCatalogUser("admin"));
  await page.waitForFunction(() => window.pendingAdminChecks.length === 1);
  await page.evaluate(() => window.pendingAdminChecks.shift()({ data: true }));
  await expect(category).toBeVisible();
  await page.locator("#category-back").click();
  await expect(tile).toBeVisible();
  await tile.click();
  await expect(category).toBeVisible();

  await page.evaluate(() => window.switchCatalogUser("admin"));
  await page.waitForFunction(() => window.pendingAdminChecks.length === 1);
  await page.evaluate(() => {
    window.switchCatalogUser(null);
    window.pendingAdminChecks.shift()({ data: true });
  });
  await expect(tile).toHaveCount(0);
  await expect(category).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Kategoriler" })).toBeVisible();
});

test("araç açıklaması bilgi düğmesinden açılır ve yerleşimi bozmaz", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto("/#belge");
  const group = page.getByRole("region", { name: "Belge ve Kitap", exact: true });
  const link = group.getByRole("link", { name: "Belge Tarayıcı", exact: true });
  const info = group.getByRole("button", { name: "Belge Tarayıcı hakkında" });
  const bubble = page.getByRole("tooltip");
  await expect(link).toBeVisible();
  await expect(bubble).toBeHidden();
  await info.focus();
  await expect(bubble).toHaveText(await info.getAttribute("data-tooltip"));
  await expect(info).toHaveAttribute("aria-describedby", "dc-tooltip");
  await page.keyboard.press("Escape");
  await expect(bubble).toBeHidden();
  await info.click();
  await expect(bubble).toBeVisible();
  await info.evaluate(button => button.dataset.tooltip = "Değişen açıklama");
  await expect(bubble).toHaveText(/Değişen açıklama/);
  await expect.poll(() => page.locator(".dc-tooltip-outgoing").count()).toBe(0);
  await info.click();
  await expect(bubble).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("Dijital Çakı sayfaları düz zemini izler, bağımsız uygulamalar kendi temasını kullanır", async ({ page }) => {
  const paths = ["/", "/hesap/", "/foto/", "/pdf-epub/", "/video/harfiyen/", "/video/harfiyen/studyo/", "/plan/vardiya/"];
  for (const path of paths) {
    await page.goto(path);
    const body = page.locator("body");
    for (const [theme, canvas] of [["light", "rgb(241, 239, 233)"], ["dark", "rgb(36, 36, 37)"]]) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await expect(body).toHaveCSS("background-image", "none");
      await expect(body).toHaveCSS("background-color", canvas);
    }
  }
  for (const path of ["/x-notes/", "/dirav/"]) {
    await page.goto(path);
    expect(await page.locator("body").evaluate(body =>
      getComputedStyle(body).getPropertyValue("--dc-canvas-base").trim())).toBe("");
  }
});

test("hesap kullanılamadığında üyelik ve giriş seçenekleri görünür", async ({ page }) => {
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: "export async function available() { return false; } export const connect = null, currentSession = null, backups = null; export class BackupConflict extends Error {}",
  }));
  await page.goto("/hesap/");
  const modes = page.getByRole("group", { name: "Hesap işlemi" });
  await expect(modes.getByRole("button", { name: "Giriş yap" })).toHaveAttribute("aria-pressed", "true");
  await modes.getByRole("button", { name: "Üye ol" }).click();
  await expect(page.getByRole("status").first()).toContainText("Hesap hizmeti şu anda kullanılamıyor");
  await expect(page.getByText("Üyeliksiz kullanımda X Notes verileri", { exact: false })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "X Notes’u üyeliksiz kullan" })).toHaveCount(0);

  const signup = page.locator("#signup");
  await expect(signup.getByRole("button", { name: "Üye ol", exact: true })).toBeDisabled();
  await expect(signup.getByRole("checkbox")).toBeChecked();
  for (const [name, destination] of [["X Notes", "/x-notes/"], ["Dirav", "/dirav/"], ["Nask", "/nask/"]]) {
    await expect(signup.getByRole("link", { name, exact: true })).toHaveAttribute("href", destination);
  }
  await signup.getByLabel("Parola", { exact: true }).fill("Güçlü12!Parola");
  await expect(signup.getByText("Güçlü", { exact: true })).toBeVisible();
  await signup.getByRole("button", { name: "Parolayı göster" }).click();
  await expect(signup.getByLabel("Parola", { exact: true })).toHaveAttribute("type", "text");
  await modes.getByRole("button", { name: "Giriş yap" }).click();
  await expect(signup).toBeHidden();
  await expect(page.locator("#login")).toBeVisible();
});

test("cam hesap sekmesi dar ekranda tıklamayı, sürüklemeyi ve klavyeyi destekler", async ({ page, browserName }) => {
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: "export async function available() { return false; } export const connect = null, currentSession = null, backups = null; export class BackupConflict extends Error {}",
  }));
  await page.setViewportSize({ width: 320, height: 820 });
  await page.goto("/hesap/");
  const group = page.getByRole("group", { name: "Hesap işlemi" });
  const login = group.getByRole("button", { name: "Giriş yap" });
  const signup = group.getByRole("button", { name: "Üye ol" });
  await expect(login).toHaveAttribute("aria-pressed", "true");
  await expectControlLayout(group, "button", 0);
  await page.locator("#email").fill("cam@example.test");
  const from = await login.boundingBox();
  const to = await signup.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(signup).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#signup-email")).toHaveValue("cam@example.test");
  await expect(group).toHaveCSS("--segment-position", "0");
  await signup.press("ArrowRight");
  await expect(login).toHaveAttribute("aria-pressed", "true");
  await signup.click();
  await expect(page.locator("#signup")).toBeVisible();

  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const start = to.x + to.width / 2;
    const end = from.x + from.width / 2;
    const y = to.y + to.height / 2;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start, y }] });
    for (let step = 1; step <= 8; step++) {
      const x = start + (end - start) * step / 8;
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(login).toHaveAttribute("aria-pressed", "true");
    await session.detach();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await group.evaluate(track => getComputedStyle(track, "::before").transitionDuration)).toBe("0s");
});

test("üyelik doğrulama gerektirmediğinde e-postasız oturum açar", async ({ page }) => {
  let autoConfirm = false;
  await page.route("**/auth/v1/settings", route => route.fulfill({
    json: { mailer_autoconfirm: autoConfirm, disable_signup: false },
  }));
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      export const available = async () => true;
      export const backups = () => ({ head: async () => null });
      const account = { user: { id: "fixture", email: "hesap@example.test" } };
      const listeners = new Set();
      window.authCalls = [];
      export const currentSession = async () => null;
      export const connect = async () => ({ auth: {
        onAuthStateChange: listener => listeners.add(listener),
        async signInWithPassword({ email, password }) {
          window.authCalls.push(["login", email, password]);
          return { error: { status: 400 } };
        },
        async signUp({ email, password, options }) {
          window.authCalls.push(["signup", email, password, options]);
          for (const listener of listeners) listener("SIGNED_IN", account);
          return { data: { session: account } };
        },
        async updateUser({ password }) {
          window.authCalls.push(["update", password]);
          return {};
        }
      } });
    `,
  }));
  await page.goto("/hesap/");
  const login = page.locator("#login");
  await expect(login.getByRole("button", { name: "Şifremi unuttum" })).toHaveCount(0);
  await login.getByLabel("E-posta adresi").fill("hesap@example.test");
  await login.getByLabel("Parola", { exact: true }).fill("Örnek1!parola");
  await login.getByRole("button", { name: "Giriş yap", exact: true }).click();
  await expect(page.locator("#status")).toContainText("Giriş yapılamadı");
  await page.locator("#choose-signup").click();
  await expect(page.locator("#signup-status")).toHaveText("Doğrulamasız üyelik henüz etkin değil.");
  await expect(page.locator("#signup-submit")).toBeDisabled();

  autoConfirm = true;
  await page.goto("/hesap/#uye-ol");
  await page.reload();
  const signup = page.locator("#signup");
  await signup.getByLabel("E-posta adresi").fill("hesap@example.test");
  await signup.getByLabel("Parola", { exact: true }).fill("Örnek1!parola");
  await signup.getByRole("button", { name: "Üye ol", exact: true }).click();
  await expect(page.locator("#status")).toHaveText("Hesabın hazır. Aynı hesapla X Notes, Dirav ve Nask’a giriş yapabilirsin.");
  await expect(page.locator("#account-details")).toBeVisible();
  const connectedApps = page.getByRole("navigation", { name: "Hesaba bağlı uygulamalar" });
  await expect(connectedApps.getByRole("link")).toHaveCount(3);
  await expect(connectedApps.getByRole("link", { name: /^X Notes/ })).toHaveAttribute("href", "/x-notes/#profile");
  await expect(connectedApps.getByRole("link", { name: "Dirav Birikimlerini aç" })).toHaveAttribute("href", "/dirav/");
  await expect(connectedApps.getByRole("link", { name: /^Nask/ })).toHaveAttribute("href", "/nask/");
  expect(await page.evaluate(() => localStorage.getItem("dc:xnotes:sync:fixture"))).toBe("true");

  await page.getByRole("button", { name: "Hesap seçenekleri" }).click();
  await page.getByRole("button", { name: "Parola belirle" }).click();
  await page.getByLabel("Yeni parola").fill("Yeni1!örnekParola");
  await page.getByRole("button", { name: "Parolayı kaydet" }).click();
  await expect(page.locator("#status")).toHaveText("Parola kaydedildi.");
  expect(await page.evaluate(() => window.authCalls)).toEqual([
    ["signup", "hesap@example.test", "Örnek1!parola", { data: { x_notes_backup: true } }],
    ["update", "Yeni1!örnekParola"],
  ]);
});

test("X Notes hesap sunucusuna tarayıcı güvenlik kuralı içinden bağlanır", async ({ page }) => {
  const project = "https://fipnkknquezczlohssms.supabase.co";
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  await page.route(project + "/rest/v1/dc_backup_heads?*", route => route.fulfill({
    status: 401, headers, json: { code: "42501", message: "permission denied for table dc_backup_heads" },
  }));
  await page.route(project + "/rest/v1/rpc/dc_backup_ready", route => route.fulfill({
    headers, json: true,
  }));
  await page.goto("/x-notes/#profile");
  await expect(page.locator("#profile-sync-login")).toBeVisible();
});

test("hesapta kaydedilen ad ve fotoğraf açık X Notes profiline yansır", async ({ context, page }) => {
  await context.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      export const available = async () => true;
      export const currentSession = async () => ({ user: { id: "profile-fixture", email: "profil@example.test" } });
      export const connect = async () => ({ auth: { onAuthStateChange() {} } });
      export const backups = (_, id, slot) => {
        const key = id + ":" + slot;
        const read = () => JSON.parse(localStorage.getItem(key) || "null");
        return {
          async head() {
            if (slot === "profile") window.profileFixtureReady = true;
            return read()?.head ?? null;
          },
          async read() {
            return new Blob([Uint8Array.from(atob(read().bytes), char => char.charCodeAt(0))]);
          },
          async save(blob) {
            const head = { revision: crypto.randomUUID(), parts: 1 };
            const bytes = btoa(Array.from(new Uint8Array(await blob.arrayBuffer()), char => String.fromCharCode(char)).join(""));
            localStorage.setItem(key, JSON.stringify({ head, bytes }));
            return head;
          },
        };
      };
    `,
  }));
  const notes = await context.newPage();
  await notes.goto("/x-notes/#profile");
  await expect(notes.locator("#page-title")).toHaveText("Benim notlarım");
  await notes.waitForFunction(() => window.profileFixtureReady === true);
  await page.goto("/hesap/");
  await page.getByRole("button", { name: "Profili düzenle" }).click();
  await page.getByLabel("Görünen ad").fill("Doğu Kaşka");
  await page.locator("#account-photo").setInputFiles({
    name: "profil.png",
    mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGM0KF7LAANMDEgANwcAQicBWIH2ijEAAAAASUVORK5CYII=", "base64"),
  });
  await page.getByRole("button", { name: "Profili kaydet" }).click();
  await expect(page.locator("#profile-status")).toHaveText("Profil hesabına kaydedildi.");
  await expect(page.locator("#profile-avatar img")).toBeVisible();
  await expect(notes.locator("#page-title")).toHaveText("Doğu Kaşka", { timeout: 15_000 });
  const portrait = notes.locator("#profile .avatar img");
  await expect(portrait).toBeVisible();
  await expect.poll(() => portrait.evaluate(image => image.naturalWidth)).toBe(4);
  await notes.reload();
  await expect(notes.locator("#page-title")).toHaveText("Doğu Kaşka");
});

test("QR logosu ve QR görseli bitmap desteği olmadan açılır", async ({ page }) => {
  await page.addInitScript(() => {
    window.createImageBitmap = async () => { throw new Error("Bitmap açılamadı"); };
  });
  await page.goto("/qr/");
  await page.locator("#text").fill("Türkçe QR örneği");
  const logo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect x="8" y="8" width="16" height="16" fill="#2e3033"/></svg>');
  const alerts = [];
  page.on("dialog", async (dialog) => {
    alerts.push(dialog.message());
    await dialog.dismiss();
  });
  await page.locator("#logo-file").setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: logo });
  await expect(page.locator("#logo-del")).toBeVisible({ timeout: 4000 });
  expect(alerts).toEqual([]);
  await page.locator("#logo-del").click();
  const png = await readFile(await download(page, "#dl"));
  await page.goto("/qr/oku/");
  await page.locator("#file").setInputFiles({ name: "qr.png", mimeType: "image/png", buffer: png });
  await expect(page.locator("#content")).toHaveValue("Türkçe QR örneği");
});

test("katalog ve uygulama girişleri dar ekranda açılır", async ({ page, baseURL, browserName }) => {
  const missing = [];
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === baseURL && url.pathname !== "/favicon.ico" && response.status() >= 400) {
      missing.push(`${response.status()} ${url.pathname}`);
    }
  });
  await page.goto("/");
  const links = page.locator("#grid .tool-list .app");
  await expect(page.getByRole("navigation", { name: "Kategoriler" }).getByRole("link").first()).toBeVisible();
  const routes = await links.evaluateAll((all) => all.map((item) => item.getAttribute("href")));

  await page.getByRole("link", { name: "Diğer Uygulamalar" }).click();
  await expect(page).toHaveURL(/\/uygulamalar\/$/);
  const independent = page.getByRole("list", { name: "Bağımsız uygulamalar" });
  await expect(independent.getByRole("link", { name: /^Dirav/ })).toHaveAttribute("href", "/dirav/");
  await expect(independent.getByRole("link", { name: /^X Notes/ })).toHaveAttribute("href", "/x-notes/");
  await expect(independent.getByRole("link", { name: /^Nask/ })).toHaveAttribute("href", "/nask/");

  const mobileRoutes = ["/uygulamalar/", "/dirav/", "/x-notes/", "/nask/", "/doviz/", "/qr/", "/qr/oku/", "/foto/gizle/"];
  const pages = browserName === "webkit" ? mobileRoutes : [...new Set(routes), "/metin-veri/", "/nask/"];
  for (const route of ["/", ...pages]) {
    await test.step(route, async () => {
      const response = await page.goto(route);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle(/\S/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    });
  }
  expect(missing).toEqual([]);
});

test("arama her kategoride çalışır ve Escape kategori görünümünü geri getirir", async ({ page }) => {
  await page.goto("/");
  const input = page.getByRole("searchbox", { name: "Araç ara" });
  const picker = page.getByRole("navigation", { name: "Kategoriler", exact: true });
  const pinned = page.locator("#pinned-tools");
  await expect(input).toBeVisible();
  await expect(pinned).toBeVisible();
  await expect(picker).toBeVisible();
  await expect(page.locator("#grid")).toBeHidden();

  await input.fill("MOV");
  const result = page.locator("#grid").getByRole("link", { name: /Sesi Yazıya Çevir/ });
  await expect(result).toBeVisible();
  await expect(picker).toBeHidden();
  await expect(pinned).toBeHidden();

  await result.press("Escape");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(picker).toBeVisible();
  await expect(pinned).toBeVisible();

  await input.fill("eşleşmeyecekörnek");
  await expect(page.locator("#no-tools")).toHaveText("Aramana uygun araç bulunamadı.");
  await expect(page.locator("#no-tools")).toBeVisible();
  await input.fill("");
  await expect(page.locator("#no-tools")).toBeHidden();
});

test("Harfiyen katalogdan aynı site içinde açılır ve özgün kaynağı gösterir", async ({ page }) => {
  await page.goto("/");
  const video = await openCategory(page, "Video ve Ses");
  const harfiyen = video.getByRole("link", { name: /Harfiyen/ });
  await expect(harfiyen).toHaveAttribute("href", "/video/harfiyen/");
  await harfiyen.click();
  await expect(page).toHaveURL(/\/video\/harfiyen\/$/);
  await expect(page.getByRole("link", { name: /Kaynak kodu/ })).toHaveAttribute("href", "https://github.com/ozcancelik/harfiyen");
  const studio = page.locator('iframe[title="Harfiyen stüdyosu"]');
  await expect(studio).toHaveAttribute("src", "./studyo/");
  await expect(studio.contentFrame().locator('input[type="file"]').first()).toBeAttached();
  await page.getByRole("link", { name: /Uygulamalar/ }).click();
  await expect(page).toHaveURL(/\/#video$/);
});

test("sabitlenen araç kalır ve kategori bağlantıları yalnızca seçili araçları açar", async ({ page }) => {
  await page.goto("/");
  const pinned = page.getByRole("region", { name: "Sabitlenenler" });
  await expect(pinned.getByRole("link", { name: "Belge Tarayıcı", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Dönüştür|Düzenle|Hesapla|Paylaş)$/ })).toHaveCount(0);
  const photo = await openCategory(page, "Fotoğraf");
  await expect(page).toHaveURL(/\/#foto$/);
  await expect(photo.getByRole("link", { name: /Fotoğraf Sıkıştır/ })).toBeVisible();
  await expect(page.locator("#grid #video")).toBeHidden();
  await photo.getByRole("button", { name: "Fotoğraf Sıkıştır aracını sabitle" }).click();
  await expect(pinned.getByRole("link", { name: "Fotoğraf Sıkıştır", exact: true })).toBeVisible();
  await page.reload();
  await expect(pinned.getByRole("link", { name: "Fotoğraf Sıkıştır", exact: true })).toBeVisible();
  await pinned.getByRole("button", { name: "Fotoğraf Sıkıştır sabitlemesini kaldır" }).click();
  await expect(photo.getByRole("button", { name: "Fotoğraf Sıkıştır aracını sabitle" })).toHaveAttribute("aria-pressed", "false");
  await page.locator("#category-back").click();
  await expect(page.getByRole("navigation", { name: "Kategoriler" })).toBeVisible();
  await expect(page.locator("#grid")).toBeHidden();
  const input = page.getByRole("searchbox", { name: "Araç ara" });
  await input.fill("saat");
  await page.goto("/#takip");
  await expect(page.getByRole("region", { name: "Takip" }).getByRole("link", { name: /Döviz ve Altın Çevirici/ })).toBeVisible();
  await expect(input).toHaveValue("");
  await expect(page.getByRole("region", { name: "Takip" }).getByRole("link", { name: "Dirav", exact: true })).toHaveAttribute("href", "/dirav/");
  await input.fill("dirav");
  await expect(page.getByRole("link", { name: "Dirav", exact: true })).toBeVisible();
});

test("not kaydı sayfa yenilemesinden sonra kalır", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 840 });
  await page.goto("/x-notes/");
  const note = page.getByText("İstanbul deneme notu", { exact: true });
  await page.locator("#quick-text").fill("İstanbul deneme notu");
  await page.locator("#quick-save").click();
  await expect(note).toBeVisible();
  await page.reload();
  await expect(note).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#open-drawer").click();
  await expect(page.locator("#profile-drawer")).toBeVisible();
});

test("kategori tüm araçları sırasıyla gösterir ve arama diğer kategorileri de kapsar", async ({ page }) => {
  await page.goto("/");
  const category = await openCategory(page, "Belge ve Kitap");
  const tools = category.getByRole("link");
  await expect(tools).toHaveCount(17);
  await expect(tools.first()).toHaveAccessibleName(/Belge Tarayıcı/);
  await expect(tools.last()).toHaveAccessibleName(/PDF Baskı Düzeni/);
  const list = category.getByRole("list");
  expect(await list.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(1);
  await expect(category.getByRole("button", { name: /Diğer araçları gör|Daha az göster/ })).toHaveCount(0);
  await expect(category.getByRole("link", { name: /PDF Ayır/ })).toBeVisible();
  const input = page.getByRole("searchbox", { name: "Araç ara" });
  await input.fill("filigran");
  await expect(category.getByRole("link", { name: /PDF Filigran/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Görsele Filigran/ })).toBeVisible();
  await input.fill("");
  await expect(tools).toHaveCount(17);
});

test("Dosya Paylaşımı ve Arşiv Açıcı katalogda açılır", async ({ page }) => {
  await page.goto("/");
  const files = await openCategory(page, "Dosya");
  await expect(files.getByRole("link", { name: /Dosya Paylaşımı/ })).toHaveAttribute("href", "/foto/paylas/");
  await expect(files.getByRole("link", { name: /Arşiv Açıcı/ })).toHaveAttribute("href", "/dosya/arsiv/");
  await files.getByRole("link", { name: /Dosya Paylaşımı/ }).click();
  await expect(page.getByRole("heading", { name: "Dosya Paylaşımı" })).toBeVisible();
  await expect(page.getByText(/Her gönderide toplam 100 MB/)).toBeVisible();
});

test("yeni araçlar ilgili kategorilerde açılır", async ({ page }) => {
  await page.goto("/");
  for (const [name, title, href] of [
    ["Fotoğraf", /Fotoğraf Bilgilerini Temizle/, "/foto/bilgileri-temizle/"],
    ["Fotoğraf", /Fotoğrafları Birleştir/, "/foto/birlestir/"],
    ["Belge ve Kitap", /PDF’yi Görsele Çevir/, "/belge/gorsele-cevir/"],
    ["Fotoğraf", /Fotoğrafı Kırp ve Döndür/, "/foto/kadraj/"],
    ["Belge ve Kitap", /PDF’den Metin Çıkar/, "/belge/pdf-araclari/?arac=metin"],
    ["Belge ve Kitap", /PDF Baskı Düzeni/, "/belge/pdf-araclari/?arac=baski"],
    ["Dosya", /Kopya Dosyaları Bul/, "/dosya/kopya-bul/"],
    ["Metin ve Veri", /CSV Veri Kontrolü/, "/metin-veri/?arac=tablo"],
    ["Dosya", /ZIP Oluştur/, "/dosya/zip-olustur/"],
    ["Dosya", /CSV ↔ Excel/, "/metin-veri/excel/"],
    ["Video ve Ses", /Video Düzenle/, "/video/duzenle/"],
    ["Video ve Ses", /Metni Seslendir/, "/video/seslendir/"],
  ]) {
    const section = await openCategory(page, name);
    const link = section.getByRole("link", { name: title });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", href);
  }
});

test("Farklı dosya türleri orijinal baytlarla paylaşılır ve ZIP olarak indirilebilir", async ({ page }) => {
  const id = "dK123456789";
  let packet;
  // WebKit's interception API omits Blob contents from multipart request bodies.
  await page.addInitScript(() => {
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (body instanceof FormData && body.get("files") instanceof Blob) {
        window.transferPacket = body.get("files").arrayBuffer();
      }
      return send.call(this, body);
    };
  });
  await page.route("https://tempfile.org/**", async (route) => {
    const request = route.request();
    const cors = { "Access-Control-Allow-Origin": "*" };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST" } });
    } else if (request.method() === "POST" && request.url().endsWith("/api/upload/local")) {
      packet = Buffer.from(await page.evaluate(async () => Array.from(new Uint8Array(await window.transferPacket))));
      await route.fulfill({
        headers: cors,
        json: { success: true, files: [{ id, size: packet.length, expiryTime: Date.now() + 3_600_000 }] },
      });
    } else if (request.url().endsWith(`/${id}/download`) && packet) {
      await route.fulfill({ headers: cors, body: packet, contentType: "application/octet-stream" });
    } else {
      await route.abort();
    }
  });

  const document = Buffer.from("%PDF-1.7\n");
  await page.goto("/foto/paylas/");
  await page.getByLabel("Dosyaları seç").setInputFiles([
    { name: "Müşteri belgesi.pdf", mimeType: "application/pdf", buffer: document },
    { name: "README", mimeType: "", buffer: Buffer.from("İlk dosya") },
    { name: "README", mimeType: "", buffer: Buffer.alloc(0) },
  ]);
  await page.getByRole("button", { name: "Yükle ve bağlantı oluştur" }).click();
  await expect(page.getByRole("status")).toHaveText("Bağlantı hazır.");
  const link = await page.getByRole("textbox", { name: "Paylaşım bağlantısı", exact: true }).inputValue();
  await page.goto(link);
  await page.reload();
  await page.getByRole("button", { name: "Dosyaları al" }).click();
  const pdf = page.getByRole("button", { name: "Müşteri belgesi.pdf dosyasını indir" });
  await expect(pdf).toBeVisible();
  const [single] = await Promise.all([page.waitForEvent("download"), pdf.click()]);
  expect(single.suggestedFilename()).toBe("Müşteri belgesi.pdf");
  expect(await readFile(await single.path())).toEqual(document);

  const [archive] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Tümünü ZIP olarak indir" }).click(),
  ]);
  const bytes = Array.from(await readFile(await archive.path()));
  const names = await page.evaluate(async (contents) => {
    const zip = await window.JSZip.loadAsync(new Uint8Array(contents));
    return Object.keys(zip.files);
  }, bytes);
  expect(names).toEqual(["Müşteri belgesi.pdf", "README", "README (2)"]);
});

test("Hesaplama kategorisi tüm araçları açar ve arama listeyi süzer", async ({ page }) => {
  await page.goto("/");
  const category = await openCategory(page, "Hesaplama");
  await expect(category.getByRole("link")).toHaveCount(20);
  await page.getByRole("searchbox", { name: "Araç ara" }).fill("yakit");
  await category.getByRole("link", { name: /Yakıt Maliyeti/ }).click();
  await expect(page.getByRole("heading", { name: "Yakıt Maliyeti" })).toBeVisible();
  await page.getByRole("link", { name: "Uygulamalar" }).click();
  await expect(page).toHaveURL(/#hesaplama$/);
  await expect(page.getByRole("region", { name: "Hesaplama", exact: true }).getByRole("link")).toHaveCount(20);
});

test("katalog araması kur çiftlerini ve barkod araçlarını doğru bulur", async ({ page }) => {
  await page.goto("/");
  const input = page.getByRole("searchbox", { name: "Araç ara" });
  for (const query of ["dolar/tl", "eur/try", "gbp/try"]) {
    await input.fill(query);
    await expect(page.getByRole("link", { name: /Döviz ve Altın Çevirici/ })).toBeVisible();
  }
  await input.fill("barkod");
  await expect(page.getByRole("link", { name: /Barkod Oluştur/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /CSV ↔ Excel/ })).toBeHidden();
});

test("kopya dosyalar adları farklı olsa da içerikle gruplanır", async ({ page }) => {
  await page.goto("/dosya/kopya-bul/");
  const bytes = Buffer.alloc(1024 * 1024 + 1, 65);
  const changed = Buffer.from(bytes);
  changed[changed.length - 1] = 66;
  const file = (name, buffer) => ({ name, buffer, mimeType: "application/octet-stream" });
  await page.getByLabel("Dosyaları seç").setInputFiles([
    file("ilk.bin", bytes), file("kopya.bin", bytes), file("ayri.bin", changed),
    file("bos.txt", Buffer.alloc(0)), file("bos-kopya.txt", Buffer.alloc(0)),
  ]);
  await page.getByRole("button", { name: "İncele" }).click();
  await expect(page.getByRole("status")).toContainText("2 kopya grubu");
  await expect(page.locator("#groups li")).toHaveText(["ilk.bin", "kopya.bin", "bos.txt", "bos-kopya.txt"]);
  await page.getByLabel("Dosyaları seç").setInputFiles([file("tek.txt", Buffer.from("Merhaba"))]);
  await expect(page.locator("#results")).toBeHidden();
  await page.getByRole("button", { name: "İncele" }).click();
  await expect(page.getByRole("status")).toContainText("0 kopya grubu");
});

test("bağlantı temizleme ve JSON biçimlendirme özgün değerleri korur", async ({ page }) => {
  await page.goto("/metin-veri/?arac=baglanti");
  await page.locator("#first").fill("https://example.org/?utm_medium=sosyal&yer=%C4%B0zmir#harita");
  await page.locator("#run").click();
  await expect(page.locator("#output")).toHaveValue("https://example.org/?yer=%C4%B0zmir#harita");
  await page.goto("/metin-veri/?arac=json");
  await page.locator("#first").fill('{"kimlik":123456789012345678901}');
  await page.locator("#run").click();
  await expect(page.locator("#output")).toHaveValue('{\n  "kimlik": 123456789012345678901\n}');
  await page.locator("#first").fill('{"eksik":}');
  await page.locator("#run").click();
  await expect(page.getByRole("status")).toContainText("Geçersiz JSON");
  await expect(page.locator("#download")).toBeDisabled();
});

test("PDF birleştirme ve kare kod sorguları ilgili araçları açar", async ({ page }) => {
  await page.goto("/");
  const input = page.getByRole("searchbox", { name: "Araç ara" });
  const results = page.locator("#grid li:not([hidden]) .app:visible");
  const merge = "/belge/pdf/?arac=birlestir";
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    for (const query of ["PDF birleştir", "PDF birleştirme", "PDF’leri birleştir", "PDF'LERİ  BİRLEŞTİR"]) {
      await input.fill(query);
      await expect(results).toHaveCount(1);
      await expect(results.first()).toHaveAttribute("href", merge);
    }
    await expectControlLayout(page.getByRole("search"), "svg, input");
    await expectControlLayout(page.locator("#grid #belge li:visible"), ":scope > .app, :scope > button", 0);
    for (const query of ["Kare kod", "karekod"]) {
      await input.fill(query);
      await expect(results).toHaveCount(2);
      expect(await results.evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(["/qr/", "/qr/oku/"]);
    }
  }
  await input.fill("pdf birleştirme");
  await results.first().click();
  await expect(page.getByRole("heading", { name: "PDF Birleştir" })).toBeVisible();
});

test("sabitlenenler ve ortak alanlar nötr temayı izler", async ({ page }) => {
  await page.goto("/");
  const pinned = page.getByRole("region", { name: "Sabitlenenler" });
  for (const theme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: theme });
    await page.evaluate(() => delete document.documentElement.dataset.theme);
    const searchSurface = await page.getByRole("search").evaluate(el => getComputedStyle(el).backgroundColor);
    await expect(pinned).toHaveCSS("background-color", searchSurface);
    expect(searchSurface).toMatch(/^rgba\(/);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 820 });
      for (const row of await pinned.locator("li").all()) {
        await expectControlLayout(row, "a, button");
      }
    }
  }
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: "export async function available() { return false; } export const connect = null, currentSession = null, backups = null; export class BackupConflict extends Error {}",
  }));
  await page.goto("/hesap/");
  const modes = page.getByRole("group", { name: "Hesap işlemi" });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await expect(page.locator(".account-panel")).toHaveCSS("background-image", "none");
    expect(await modes.evaluate(el => getComputedStyle(el, "::before").backgroundImage)).toBe("none");
    for (const width of widths) {
      await page.setViewportSize({ width, height: 820 });
      await expectControlLayout(modes, "button");
    }
  }
  await page.goto("/dosya/toplu-adlandir/");
  const prefix = page.getByLabel("Dosya adı öneki");
  for (const [theme, canvas] of [["light", "rgb(241, 239, 233)"], ["dark", "rgb(36, 36, 37)"]]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    await expect(prefix).toHaveCSS("background-color", canvas);
  }
});

test("profil uzak denetimi beklerken aynı hesaptan açılır ve fotoğraf tekrar inmez", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("sb-fipnkknquezczlohssms-auth-token", "{}"));
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      const readiness = sessionStorage.getItem("delay-profile")
        ? new Promise(resolve => { window.allowProfileService = resolve; })
        : Promise.resolve(true);
      export const available = () => readiness;
      let userId = "profile-cache-test";
      const listeners = new Set();
      const session = () => ({ user: { id: userId, email: "profil@example.test" } });
      export const currentSession = async () => session();
      export const connect = async () => ({ auth: { onAuthStateChange(listener) { listeners.add(listener); } } });
      window.switchProfileAccount = () => {
        userId = "different-account";
        for (const listener of listeners) listener("SIGNED_IN", session());
      };
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGM0KF7LAANMDEgANwcAQicBWIH2ijEAAAAASUVORK5CYII=";
      window.profileDownloads = 0;
      export const backups = (_, id) => ({
        async head() {
          if (sessionStorage.getItem("delay-profile") && id === "profile-cache-test") {
            await new Promise(resolve => { window.finishProfileHead = resolve; });
          }
          return id === "profile-cache-test" ? { revision: "first", parts: 1 } : null;
        },
        async read() {
          window.profileDownloads++;
          return new Blob(['"Hızlı Profil"\\n', Uint8Array.from(atob(png), c => c.charCodeAt(0))]);
        }
      });
    `,
  }));
  await page.goto("/hesap/");
  await expect(page.locator("#account-display-name")).toHaveText("Hızlı Profil");
  await expect(page.locator("#profile-avatar img")).toBeVisible();
  expect(await page.evaluate(() => window.profileDownloads)).toBe(1);
  await expect.poll(() => page.evaluate(async () => {
    const { readProfileCache } = await import("/hesap/profile-cache.js?v=1");
    return (await readProfileCache("profile-cache-test"))?.head.revision;
  })).toBe("first");

  await page.evaluate(() => sessionStorage.setItem("delay-profile", "true"));
  await page.reload();
  await page.waitForFunction(() => typeof window.allowProfileService === "function");
  await expect(page.locator("#account-display-name")).toHaveText("Hızlı Profil");
  await expect(page.locator("#profile-avatar img")).toBeVisible();
  expect(await page.evaluate(() => typeof window.finishProfileHead)).toBe("undefined");
  const edit = page.getByRole("button", { name: "Profili düzenle" });
  await expect(edit).toBeDisabled();
  await page.evaluate(() => window.allowProfileService(true));
  await page.waitForFunction(() => typeof window.finishProfileHead === "function");
  await page.evaluate(() => window.finishProfileHead());
  await expect(edit).toBeEnabled();
  expect(await page.evaluate(() => window.profileDownloads)).toBe(0);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    await expectControlLayout(page.locator(".account-topbar"), ".account-home, .account-toolbar button");
  }
  await page.goto("/");
  await page.waitForFunction(() => typeof window.allowProfileService === "function");
  await expect(page.locator("#catalog-account-photo")).toBeVisible();
  expect(await page.evaluate(() => window.profileDownloads)).toBe(0);
  await page.goto("/hesap/");
  await expect(page.locator("#account-display-name")).toHaveText("Hızlı Profil");
  await page.evaluate(() => window.switchProfileAccount());
  await expect(page.locator("#account-display-name")).toHaveText("Profilim");
  await expect(page.locator("#profile-avatar img")).toHaveCount(0);
});

test("hesap bağlantısı zaman aşımından sonra aynı sayfada yeniden denenebilir", async ({ page }) => {
  await page.clock.install();
  const headers = { "access-control-allow-origin": "*" };
  await page.route("**/rest/v1/rpc/dc_backup_ready", route => route.fulfill({ headers, json: true }));
  await page.route("**/auth/v1/settings", route => route.fulfill({
    headers, json: { mailer_autoconfirm: true, disable_signup: false },
  }));

  let waiting;
  let checks = 0;
  await page.route("**/rest/v1/dc_backup_heads?*", route => {
    checks += 1;
    if (checks === 1) {
      waiting = route;
      return;
    }
    return route.fulfill({
      status: 401, headers, json: { code: "42501", message: "permission denied for table dc_backup_heads" },
    });
  });

  await page.goto("/hesap/");
  await expect.poll(() => checks).toBe(1);
  await expect(page.locator("#auth-modes")).toBeHidden();
  await page.clock.fastForward(8100);
  const retry = page.getByRole("button", { name: "Bağlantıyı yeniden dene" });
  await expect(retry).toBeVisible();
  await expect(page.locator("#status")).toHaveText("Hesap hizmeti şu anda kullanılamıyor.");
  await waiting.abort();
  await page.locator("#email").fill("profil@example.test");
  await retry.click();
  await expect(page.locator("#login-submit")).toBeEnabled();
  await expect(page.locator("#email")).toHaveValue("profil@example.test");
  await expect(retry).toBeHidden();
  expect(checks).toBe(2);
});

test("profil menüsü fotoğrafın altına açılır ve görünüm seçimi menünün içinde kalır", async ({ page, browserName }) => {
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType: "text/javascript",
    body: `
      export class BackupConflict extends Error {}
      export const available = async () => true;
      export const backups = () => ({ head: async () => null });
      export const connect = async () => ({ auth: { onAuthStateChange() {} } });
      export const currentSession = async () => ({ user: { id: "menu-test", email: "uzun.profil.adresi@example.test" } });
    `,
  }));
  await page.goto("/hesap/");
  const trigger = page.getByRole("button", { name: "Hesap seçenekleri" });
  const menu = page.locator("#user-menu");
  const activate = target => browserName === "webkit" ? target.tap() : target.click();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 820 });
    await activate(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toBeVisible();
    await menu.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const [anchor, box] = await Promise.all([trigger.boundingBox(), menu.boundingBox()]);
    expect(box.y - anchor.y - anchor.height).toBeGreaterThanOrEqual(8);
    expect(Math.abs(box.x + box.width - anchor.x - anchor.width)).toBeLessThan(2);
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
    await expectControlLayout(menu.locator(".account-theme-options"), "label");
    await expect(menu.locator('input[value="system"]')).toBeChecked();
    await expect(menu.locator('input[value="system"]')).not.toBeFocused();
    await activate(menu.getByText("Koyu", { exact: true }));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(menu).toBeVisible();
    await activate(menu.getByText("Açık", { exact: true }));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await activate(menu.getByText("Cihaz ayarı", { exact: true }));
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
    await activate(trigger);
    await expect(menu).toBeHidden();
  }
  await trigger.press("ArrowDown");
  const deviceTheme = menu.getByRole("radio", { name: "Cihaz ayarı" });
  await expect(deviceTheme).toBeFocused();
  await deviceTheme.press("ArrowRight");
  await expect(menu.getByRole("radio", { name: "Açık", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(menu).toBeHidden();
  await activate(trigger);
  if (browserName === "webkit") await page.touchscreen.tap(8, 200);
  else await page.mouse.click(8, 200);
  await expect(menu).toBeHidden();
});

test("eski hesaplama sabitlemeleri taşınır ve diğer sekmenin eklediği araç korunur", async ({ page }) => {
  const key = "dijital-caki-sabitlenenler-v1";
  await page.addInitScript(key => localStorage.setItem(key, JSON.stringify(["/hesaplama/?arac=zam"])), key);
  await page.goto("/");
  await expect(page.locator('#pinned-list a[href="/hesapkitap/?arac=zam"]')).toBeVisible();
  await openCategory(page, "Fotoğraf");
  await page.evaluate(key => localStorage.setItem(key, JSON.stringify(["/hesapkitap/?arac=zam", "/qr/"])), key);
  await page.getByRole("button", { name: "Fotoğraf Sıkıştır aracını sabitle" }).click();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)).toContain("/qr/");
});

test("araç açıklamasını Escape ile kapatmak aramayı silmez", async ({ page }) => {
  await page.goto("/");
  const input = page.locator("#tool-search");
  await input.fill("pdf birleştir");
  const info = page.locator("#grid .tool-info:visible").first();
  await info.click();
  await expect(page.locator("#dc-tooltip")).toBeVisible();
  await info.press("Escape");
  await expect(page.locator("#dc-tooltip")).toBeHidden();
  await expect(input).toHaveValue("pdf birleştir");
  await info.press("Escape");
  await expect(input).toHaveValue("");
});

test("X Notes geçersiz yedeği yerel notları değiştirmeden reddeder", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 840 });
  await page.goto("/x-notes/");
  await page.locator("#quick-text").fill("Yerel örnek kayıt");
  await page.locator("#quick-save").click();
  await expect(page.getByText("Yerel örnek kayıt", { exact:true })).toBeVisible();
  const file = await page.evaluate(async () => {
    const {pack,unpack} = await import("/x-notes/archive.js?v=2");
    const data = { notes:[{id:"a",content:"Not",tags:["kitap"],images:[],createdAt:1}], profiles:[], drafts:[] };
    await unpack(pack(data));
    data.notes[0].createdAt = "geçersiz";
    return Array.from(new Uint8Array(await pack(data).arrayBuffer()));
  });
  await page.locator("[data-backup]:visible").first().click();
  await page.locator("#backup-file").setInputFiles({name:"ornek.xnotes",mimeType:"application/octet-stream",buffer:Buffer.from(file)});
  await page.locator("#backup-restore-file").click();
  await expect(page.locator("#backup-status")).toContainText("geçersiz not");
  await page.reload();
  await expect(page.getByText("Yerel örnek kayıt", { exact:true })).toBeVisible();
});

test("X Notes yedekleri etiket, taslak ve döngü hatalarını yakalar", async ({ page }) => {
  await page.goto("/");
  const failures = await page.evaluate(async () => {
    const {pack,unpack} = await import("/x-notes/archive.js?v=2");
    const note = {id:"a",content:"test",tags:[],images:[],createdAt:1};
    const cases = [{notes:[{...note,tags:[null]}]}, {notes:[{...note,parentId:"a"}]},
      {drafts:[{...note,updatedAt:2,tags:"",imageIds:["eksik"]}]}];
    return Promise.all(cases.map(async data => {
      try { await unpack(pack({notes:[],drafts:[],profiles:[],...data})); return false; }
      catch { return true; }
    }));
  });
  expect(failures).toEqual([true,true,true]);
});

test("gecikmiş oturum yanıtı yeni hesabı geri almaz", async ({page})=>{
  await page.route("**/hesap/cloud.js?*", route => route.fulfill({
    contentType:"text/javascript",
    body:`
      export class BackupConflict extends Error {}
      export const available=async()=>true;
      export const backups=()=>({head:async()=>null});
      const latest={user:{id:"second",email:"ikinci@example.test"}};
      export const connect=async()=>({auth:{onAuthStateChange(fn){fn("SIGNED_IN", latest)}}});
      export const currentSession=async()=>({user:{id:"first",email:"ilk@example.test"}});
    `,
  }));
  await page.goto("/hesap/");
  await expect(page.locator("#account-email")).toHaveText("ikinci@example.test");
});

test("yeni dosya seçimi sürmekte olan karşılaştırmayı hemen durdurur",async({page})=>{
  await page.goto("/dosya/kopya-bul/");
  const input=page.locator("#files");
  const file={name:"a.txt",mimeType:"text/plain",buffer:Buffer.from("örnek")};
  await input.setInputFiles([file,{...file,name:"b.txt"}]);
  await page.evaluate(()=>{
    const original=Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer=function(){
      Blob.prototype.arrayBuffer=original;
      return new Promise(resolve=>{ window.resumeFileRead=()=>resolve(original.call(this)); });
    };
  });
  await page.locator("#run").click();
  await page.waitForFunction(()=>typeof window.resumeFileRead==="function");
  await input.setInputFiles([file]);
  await expect(page.locator("#progress")).toBeHidden();
  await expect(page.locator("#cancel")).toBeHidden();
  await page.locator("#run").click();
  await page.evaluate(()=>window.resumeFileRead());
  await expect(page.locator("#groups")).toContainText("bulunamadı");
});
