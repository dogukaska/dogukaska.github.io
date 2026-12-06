import { available, connect, currentSession } from "./cloud.js?v=2";
import { accountMenu } from "./menu.js?v=1";
import { passwordField, passwordStrength } from "./password.js?v=1";
import { tooltips } from "./tooltip.js?v=2";

import { watchProfile } from "./profile.js?v=1";

const $ = id => document.getElementById(id);
const status = message => $("status").textContent = message;
const closeLoginPassword = passwordField($("login-password"), $("show-login-password"));
const resetSignupPassword = passwordField($("signup-password"), $("show-signup-password"));
const resetNewPassword = passwordField($("new-password"), $("show-new-password"));
const expandMenu = accountMenu($("user-menu-button"), $("user-menu"));
passwordStrength($("new-password"), $("password-meter"), $("password-level"), $("password-guide"));
passwordStrength($("signup-password"), $("signup-meter"), $("signup-level"), $("signup-guide"));
tooltips();

let view = location.hash === "#uye-ol" ? "signup" : "login";
let signedIn = false;
let connected = false;
let submitting = false;
const submitButtons = [$("login-submit"), $("signup-submit")];

function renderAuth() {
  $("auth-modes").hidden = $("continue-locally").hidden = signedIn;
  $("login").hidden = signedIn || view !== "login";
  $("signup").hidden = signedIn || view !== "signup";
  $("signed-in").hidden = !signedIn;
  $("choose-login").setAttribute("aria-pressed", String(view === "login"));
  $("choose-signup").setAttribute("aria-pressed", String(view === "signup"));
  for (const button of submitButtons) button.disabled = !connected || submitting;
}

function chooseView(next) {
  if (next === view || submitting) return;
  view = next;
  if (view === "signup") {
    $("signup-email").value ||= $("email").value;
    closeLoginPassword();
  } else {
    $("email").value ||= $("signup-email").value;
    resetSignupPassword();
  }
  if (connected) status("");
  renderAuth();
}
$("choose-signup").addEventListener("click", () => chooseView("signup"));
$("choose-login").addEventListener("click", () => chooseView("login"));
renderAuth();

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
  signedIn = Boolean(session);
  renderAuth();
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
    status("Üyelik ve giriş şu anda kullanılamıyor. X Notes’u bu tarayıcıda kullanabilirsin.");
    return;
  }
  const client = await connect();
  connected = true;
  status("");
  render(await currentSession());
  setupProfile().catch(() => status("Profil servisi açılamadı."));
  client.auth.onAuthStateChange((event, session) => {
    render(session);
    if (event === "SIGNED_IN") {
      closeLoginPassword();
      resetSignupPassword();
      status("");
    }
    if (event === "SIGNED_OUT") {
      expandMenu(false);
      $("set-password").hidden = true;
      resetNewPassword();
    }
  });

  const redirectTo = new URL("./", location.href).href;
  $("password-mode").addEventListener("click", () => { if (!submitting) setPasswordMode(!passwordMode); });
  $("signup").addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting || !connected) return;
    submitting = true;
    renderAuth();
    status("Üyelik oluşturuluyor…");
    const backup = $("signup-backup").checked;
    try {
      const { data, error } = await client.auth.signUp({
        email: $("signup-email").value.trim(),
        password: $("signup-password").value,
        options: { emailRedirectTo: redirectTo, data: { x_notes_backup: backup } },
      });
      if (error) {
        status("Üyelik açılamadı. Adresini ve parola koşullarını kontrol et.");
        return;
      }
      if (data.user?.id && (data.session || data.user.identities?.length)) {
        try { localStorage.setItem("dc:xnotes:sync:" + data.user.id, String(backup)); } catch {}
      }
      resetSignupPassword();
      status(data.session ? "Hesabın hazır. X Notes’u açabilirsin."
        : "Üyeliğini tamamlamak için gelen kutundaki doğrulama bağlantısını bu tarayıcıda aç.");
    } catch { status("Üyelik açılamadı. Biraz sonra tekrar dene."); }
    finally { submitting = false; renderAuth(); }
  });
  $("login").addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting || !connected) return;
    const mode = passwordMode;
    const email = $("email").value.trim();
    submitting = true;
    renderAuth();
    status(mode ? "Giriş yapılıyor…" : "Bağlantı gönderiliyor…");
    try {
      const { error } = mode
        ? await client.auth.signInWithPassword({ email, password: $("login-password").value })
        : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: false } });
      status(mode
        ? error ? "Giriş yapılamadı. E-posta adresini ve parolanı kontrol et." : ""
        : "Adresine ait bir hesap varsa giriş bağlantısı gönderilir. Gelen kutunu bu tarayıcıda aç.");
    } catch { status(mode ? "Giriş yapılamadı." : "Bağlantı gönderilemedi."); }
    finally { submitting = false; renderAuth(); }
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
