import { available, connect, currentSession } from "./cloud.js?v=2";
import { accountMenu } from "./menu.js?v=1";
import { passwordField, passwordStrength } from "./password.js?v=2";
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
let recovering = false;
let connected = false;
let submitting = false;
const recoveryKey = "dc:password-recovery";
const submitButtons = [$("login-submit"), $("signup-submit"), $("forgot-submit")];

function renderAuth() {
  $("auth-modes").hidden = signedIn || view === "forgot";
  $("local-storage-note").hidden = signedIn;
  for (const form of ["login", "signup", "forgot"]) $(form).hidden = signedIn || view !== form;
  $("signed-in").hidden = !signedIn;
  $("account-details").hidden = recovering;
  if (recovering) $("set-password").hidden = false;
  $("choose-login").setAttribute("aria-pressed", String(view === "login"));
  $("choose-signup").setAttribute("aria-pressed", String(view === "signup"));
  for (const button of submitButtons) button.disabled = !connected || submitting;
}

function chooseView(next) {
  if (next === view || submitting) return;
  const email = ({ login: $("email"), signup: $("signup-email"), forgot: $("forgot-email") })[view].value;
  closeLoginPassword();
  resetSignupPassword();
  view = next;
  const input = ({ login: $("email"), signup: $("signup-email"), forgot: $("forgot-email") })[view];
  input.value = email;
  if (connected) status("");
  renderAuth();
  if (next === "forgot" || document.activeElement === document.body) input.focus();
}
$("choose-signup").addEventListener("click", () => chooseView("signup"));
$("choose-login").addEventListener("click", () => chooseView("login"));
$("forgot-password").addEventListener("click", () => chooseView("forgot"));
$("back-to-login").addEventListener("click", () => chooseView("login"));
renderAuth();

function render(session, event) {
  signedIn = Boolean(session);
  if (event === "PASSWORD_RECOVERY" && session) {
    recovering = true;
    try { sessionStorage.setItem(recoveryKey, session.user.id); } catch {}
  } else if (!session) {
    recovering = false;
  } else if (!recovering) {
    try { recovering = sessionStorage.getItem(recoveryKey) === session.user.id; } catch {}
  }
  renderAuth();
  $("address").textContent = session?.user.email ?? "";
}

function clearRecovery() {
  recovering = false;
  try { sessionStorage.removeItem(recoveryKey); } catch {}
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
    status("Hesap hizmeti şu anda kullanılamıyor.");
    return;
  }
  const callback = new URL(location.href);
  const client = await connect();
  client.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") {
      clearRecovery();
      expandMenu(false);
      $("set-password").hidden = true;
      resetNewPassword();
    }
    render(session, event);
    if (event === "SIGNED_IN") {
      closeLoginPassword();
      resetSignupPassword();
      status("");
    }
    if (event === "PASSWORD_RECOVERY") {
      status("");
      $("new-password").focus();
    }
  });
  const session = await currentSession();
  connected = true;
  status("");
  render(session);
  if (!recovering && (callback.searchParams.has("error_code") || new URL(location.href).searchParams.has("code")
    || new URLSearchParams(callback.hash.slice(1)).has("error_code"))) {
    status("E-posta bağlantısı geçersiz veya süresi dolmuş. Bağlantıyı isteyen tarayıcıdan açmayı dene.");
  }
  setupProfile().catch(() => status("Profil servisi açılamadı."));

  const redirectTo = new URL("./", location.href).href;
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
    submitting = true;
    renderAuth();
    status("Giriş yapılıyor…");
    try {
      const { error } = await client.auth.signInWithPassword({
        email: $("email").value.trim(),
        password: $("login-password").value,
      });
      status(error ? "Giriş yapılamadı. E-posta adresini ve parolanı kontrol et." : "");
    } catch { status("Giriş yapılamadı. Biraz sonra tekrar dene."); }
    finally { submitting = false; renderAuth(); }
  });

  $("forgot").addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting || !connected) return;
    submitting = true;
    renderAuth();
    status("Bağlantı isteniyor…");
    try {
      const { error } = await client.auth.resetPasswordForEmail($("forgot-email").value.trim(), { redirectTo });
      if (error?.status === 429 || error?.status >= 500) status("Bağlantı gönderilemedi. Biraz sonra tekrar dene.");
      else status("Bu adrese ait bir hesap varsa sıfırlama bağlantısı gönderilir. Bağlantıyı bu tarayıcıda aç.");
    } catch { status("Bağlantı gönderilemedi. Biraz sonra tekrar dene."); }
    finally { submitting = false; renderAuth(); }
  });

  $("open-password").addEventListener("click", () => {
    expandMenu(false);
    $("set-password").hidden = false;
    $("new-password").focus();
  });
  $("cancel-password").addEventListener("click", async event => {
    if (recovering) {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) status("Oturum kapatılamadı. Yeniden dene.");
        else { $("email").focus(); status("Parola değiştirilmedi."); }
      } catch { status("Oturum kapatılamadı. Yeniden dene."); }
      finally { button.disabled = false; }
      return;
    }
    $("set-password").hidden = true;
    resetNewPassword();
    $("user-menu-button").focus();
  });
  $("set-password").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("save-password");
    if (button.disabled) return;
    button.disabled = $("cancel-password").disabled = true;
    status("Parola kaydediliyor…");
    try {
      const { error } = await client.auth.updateUser({ password: $("new-password").value });
      if (error) status("Parola kaydedilemedi. Daha uzun bir parola dene veya yeniden giriş yap.");
      else {
        clearRecovery();
        $("set-password").hidden = true;
        renderAuth();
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
