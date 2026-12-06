import { available, connect, currentSession } from "./cloud.js?v=2";
import { accountMenu } from "./menu.js?v=1";
import { passwordField, passwordStrength } from "./password.js?v=1";
import { tooltips } from "./tooltip.js?v=2";

import { watchProfile } from "./profile.js?v=1";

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
  setupProfile().catch(() => status("Profil servisi açılamadı."));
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
async function setupProfile() {
  const form = $("account-profile");
  const name = $("account-name");
  const image = $("account-photo");
  const preview = $("account-photo-preview");
  const remove = $("remove-photo");
  const submit = $("save-profile");
  const message = text => { $("profile-status").textContent = text; };
  let state, shown, photo, url;
  let edited = false;
  function showPhoto(file) {
    if (url) URL.revokeObjectURL(url);
    url = file ? URL.createObjectURL(file) : null;
    if (url) preview.src = url;
    else preview.removeAttribute("src");
    preview.hidden = remove.hidden = !file;
  }
  const shared = await watchProfile(next => {
    const differentUser = next?.userId !== state?.userId;
    state = next;
    form.hidden = !next?.ready;
    if (differentUser || !edited) {
      shown = next;
      edited = false;
      name.value = next?.profile?.name ?? "";
      image.value = "";
      photo = next?.profile?.photo ?? null;
      showPhoto(photo);
      message("");
    }
  }, () => status("Hesap profili alınamadı. Sayfayı yenileyerek tekrar dene."));
  if (!shared) return;

  name.addEventListener("input", () => { edited = true; });
  image.addEventListener("change", () => {
    if (!image.files.length) return;
    photo = image.files[0];
    edited = true;
    showPhoto(photo);
  });
  remove.addEventListener("click", () => {
    photo = null;
    image.value = "";
    edited = true;
    showPhoto(null);
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    for (const field of [submit, name, image, remove]) field.disabled = true;
    try {
      await shared.save({ name: name.value, photo }, shown);
      edited = false;
      shown = state;
      name.value = state?.profile?.name ?? "";
      photo = state?.profile?.photo ?? null;
      image.value = "";
      showPhoto(photo);
      message("Profil kaydedildi.");
    } catch (error) {
      if (state && shown?.userId === state.userId && shown?.head?.revision !== state.head?.revision) {
        edited = false;
        shown = state;
        name.value = state.profile?.name ?? "";
        photo = state.profile?.photo ?? null;
        image.value = "";
        showPhoto(photo);
      }
      message(error.message || "Profil kaydedilemedi.");
    } finally {
      for (const field of [submit, name, image, remove]) field.disabled = false;
    }
  });
}
start().catch(() => status("Hesap servisi açılamadı. Biraz sonra yeniden dene."));
