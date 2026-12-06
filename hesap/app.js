import { available, connect, currentSession } from "./cloud.js?v=1";
import { accountMenu } from "./menu.js?v=1";
import { passwordField, passwordStrength } from "./password.js?v=1";
import { tooltips } from "./tooltip.js?v=1";

const $ = id => document.getElementById(id);
const status = message => $("status").textContent = message;
const closeLoginPassword = passwordField($("login-password"), $("show-login-password"));
const resetNewPassword = passwordField($("new-password"), $("show-new-password"));
const expandMenu = accountMenu($("user-menu-button"), $("user-menu"));
passwordStrength($("new-password"), $("password-meter"), $("password-level"), $("password-guide"));
tooltips();

let passwordMode = false;
function setPasswordMode(enabled) {
  passwordMode = enabled;
  $("password-mode").setAttribute("aria-pressed", String(enabled));
  $("password-mode").textContent = enabled ? "E-postayla giriş" : "Parolayla giriş";
  $("login-password-panel").hidden = !enabled;
  $("login-password").required = enabled;
  $("login-submit").textContent = enabled ? "Giriş yap" : "Giriş bağlantısı gönder";
  if (!enabled) closeLoginPassword();
}

function render(session) {
  $("login").hidden = Boolean(session);
  $("signed-in").hidden = !session;
  $("address").textContent = session?.user.email ?? "";
}

const theme = $("account-theme");
const syncTheme = () => { theme.value = document.documentElement.dataset.theme || "system"; };
syncTheme();
new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
theme.addEventListener("change", () => {
  const value = theme.value;
  try { if (value === "system") localStorage.removeItem("tema"); else localStorage.setItem("tema", value); } catch {}
  if (value === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
});

async function start() {
  if (!await available()) {
    status("Bulut hesabı henüz etkin değil.");
    return;
  }
  const client = await connect();
  render(await currentSession());
  client.auth.onAuthStateChange((event, session) => {
    render(session);
    if (event === "SIGNED_IN") {
      closeLoginPassword();
      status("");
    }
    if (event === "SIGNED_OUT") {
      expandMenu(false);
      $("set-password").hidden = true;
      resetNewPassword();
    }
  });

  $("password-mode").addEventListener("click", () => setPasswordMode(!passwordMode));
  $("login").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("login-submit");
    const mode = passwordMode;
    const email = $("email").value.trim();
    button.disabled = true;
    status(mode ? "Giriş yapılıyor…" : "Bağlantı gönderiliyor…");
    try {
      const { error } = mode
        ? await client.auth.signInWithPassword({ email, password: $("login-password").value })
        : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: new URL("./", location.href).href } });
      status(error
        ? mode ? "Giriş yapılamadı. E-posta adresini ve parolanı kontrol et." : "Bağlantı gönderilemedi. Adresini kontrol et veya biraz sonra tekrar dene."
        : mode ? "" : "E-postandaki bağlantıyı bu tarayıcıda aç.");
    } catch { status(mode ? "Giriş yapılamadı." : "Bağlantı gönderilemedi."); }
    finally { button.disabled = false; }
  });

  $("open-password").addEventListener("click", () => {
    expandMenu(false);
    $("set-password").hidden = false;
    $("new-password").focus();
  });
  $("cancel-password").addEventListener("click", () => {
    $("set-password").hidden = true;
    resetNewPassword();
    $("user-menu-button").focus();
  });
  $("set-password").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("save-password");
    button.disabled = true;
    status("Parola kaydediliyor…");
    try {
      const { error } = await client.auth.updateUser({ password: $("new-password").value });
      if (error) status("Parola kaydedilemedi. Daha uzun bir parola dene veya yeniden giriş yap.");
      else {
        $("set-password").hidden = true;
        resetNewPassword();
        $("user-menu-button").focus();
        status("Parola kaydedildi.");
      }
    } catch { status("Parola kaydedilemedi."); }
    finally { button.disabled = false; }
  });
  $("sign-out").addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      status(error ? "Çıkış işlemi tamamlanamadı." : "Çıkış yaptın.");
    } catch { status("Çıkış işlemi tamamlanamadı."); }
    finally { button.disabled = false; }
  });
}
start().catch(() => status("Hesap servisi açılamadı. Biraz sonra yeniden dene."));
