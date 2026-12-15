import { glassTabs } from "./glass-tabs.js?v=1";
import { projectUrl, publishableKey } from "./config.js?v=1";
import { available, connect, currentSession } from "./cloud.js?v=3";
import { accountMenu } from "./menu.js?v=2";
import { passwordField, passwordStrength } from "./password.js?v=2";
import { tooltips } from "./tooltip.js?v=3";

import { watchProfile } from "./profile.js?v=4";

const $ = id => document.getElementById(id);
const status = message => $("status").textContent = message;
const selectAuthTab = glassTabs($("auth-modes"));
const closeLoginPassword = passwordField($("login-password"), $("show-login-password"));
const resetSignupPassword = passwordField($("signup-password"), $("show-signup-password"));
const resetNewPassword = passwordField($("new-password"), $("show-new-password"));
const expandMenu = accountMenu($("user-menu-button"), $("user-menu"));
passwordStrength($("new-password"), $("password-meter"), $("password-level"), $("password-guide"));
passwordStrength($("signup-password"), $("signup-meter"), $("signup-level"), $("signup-guide"));
tooltips();

let view = location.hash === "#uye-ol" ? "signup" : "login";
let signedIn = false;
let checkingSession = true;
let recovering = false;
let connected = false;
let submitting = false;
let signupEnabled = false;
let accountUser;
let sharedProfile;
let avatarUrl;
let paintedPhoto;
let paintedInitials;
let accountStarted = false;
let profileWatcher;
let changingPassword = false;
const recoveryKey = "dc:password-recovery";

function renderAuth() {
  const guest = !checkingSession && !signedIn;
  $("auth-modes").hidden = !guest;
  for (const form of ["login", "signup"]) $(form).hidden = !guest || view !== form;
  $("signed-in").hidden = checkingSession || !signedIn;
  $("account-portrait-menu").hidden = checkingSession || !signedIn || recovering;
  $("account-emblem").hidden = signedIn;
  $("account-details").hidden = recovering || changingPassword;
  $("set-password").hidden = !recovering && !changingPassword;
  selectAuthTab("choose-" + view);
  $("login-submit").disabled = !connected || submitting;
  $("signup-submit").disabled = !connected || submitting || !signupEnabled;
}

function chooseView(next) {
  if (next === view || submitting) return;
  const email = $(view === "login" ? "email" : "signup-email").value;
  closeLoginPassword();
  resetSignupPassword();
  view = next;
  const input = $(view === "login" ? "email" : "signup-email");
  input.value = email;
  if (connected) status("");
  renderAuth();
  if (document.activeElement === document.body) input.focus();
}
$("choose-signup").addEventListener("click", () => chooseView("signup"));
$("choose-login").addEventListener("click", () => chooseView("login"));
renderAuth();

function paintIdentity() {
  const profile = accountUser && sharedProfile?.userId === accountUser.id ? sharedProfile.profile : null;
  const email = accountUser?.email ?? "";
  const name = profile?.name || "Profilim";
  $("account-display-name").textContent = $("menu-name").textContent = name;
  $("account-email").textContent = $("address").textContent = email;

  const photo = profile?.photo ?? null;
  const initials = (profile?.name
    ? profile.name.split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join("")
    : Array.from(email)[0] || "H").toLocaleUpperCase("tr-TR");
  if (photo === paintedPhoto && (photo || initials === paintedInitials)) return;
  paintedPhoto = photo;
  paintedInitials = initials;
  if (avatarUrl) URL.revokeObjectURL(avatarUrl);
  avatarUrl = photo ? URL.createObjectURL(photo) : null;
  for (const avatar of [$("profile-avatar"), $("menu-avatar")]) {
    if (!avatarUrl) { avatar.textContent = initials; continue; }
    const portrait = new Image();
    portrait.src = avatarUrl;
    portrait.alt = "";
    avatar.replaceChildren(portrait);
  }
}

function render(session, event) {
  signedIn = Boolean(session);
  const user = session?.user ?? null;
  if (accountUser?.id !== user?.id) {
    changingPassword = false;
    recovering = false;
  }
  accountUser = user;
  if (event === "PASSWORD_RECOVERY" && session) {
    recovering = true;
    try { sessionStorage.setItem(recoveryKey, session.user.id); } catch {}
  } else if (!session) {
    recovering = false;
  } else if (!recovering) {
    try { recovering = sessionStorage.getItem(recoveryKey) === session.user.id; } catch {}
  }
  renderAuth();
  paintIdentity();
}

function clearRecovery() {
  recovering = false;
  try { sessionStorage.removeItem(recoveryKey); } catch {}
}

const theme = $("account-theme");
const syncTheme = () => {
  const value = document.documentElement.dataset.theme || "system";
  for (const option of theme.querySelectorAll("input")) option.checked = option.value === value;
};
syncTheme();
new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
theme.addEventListener("change", event => {
  const value = event.target.value;
  try { if (value === "system") localStorage.removeItem("tema"); else localStorage.setItem("tema", value); } catch {}
  if (value === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
});

async function checkSignup() {
  try {
    const response = await fetch(projectUrl + "/auth/v1/settings", {
      headers: { apikey: publishableKey }, cache: "no-store",
    });
    if (!response.ok) throw Error();
    const settings = await response.json();
    signupEnabled = settings.mailer_autoconfirm === true && settings.disable_signup === false;
    if (!signupEnabled) $("signup-status").textContent = "Doğrulamasız üyelik henüz etkin değil.";
  } catch {
    $("signup-status").textContent = "Üyelik ayarları şu anda kontrol edilemiyor.";
  }
  $("signup-status").hidden = signupEnabled;
  renderAuth();
}

async function start() {
  const readiness = available();
  const callback = new URL(location.href);
  const client = await connect();
  let authReceived = false;
  const authListener = client.auth.onAuthStateChange((event, session) => {
    authReceived = true;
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
  const session = await currentSession().catch(error => {
    authListener?.data?.subscription?.unsubscribe();
    throw error;
  });
  // An auth event may have superseded the pending initial read.
  if (!authReceived) render(session);
  if (signedIn) {
    checkingSession = false;
    status("");
    renderAuth();
  }
  if (!recovering && (callback.searchParams.has("error_code") || new URL(location.href).searchParams.has("code")
    || new URLSearchParams(callback.hash.slice(1)).has("error_code"))) {
    status("E-posta bağlantısı geçersiz veya süresi dolmuş. Bağlantıyı isteyen tarayıcıdan açmayı dene.");
  }
  profileWatcher = setupProfile().catch(() => { status("Profil servisi açılamadı."); return null; });
  $("signup").addEventListener("submit", async event => {
    event.preventDefault();
    if (submitting || !connected || !signupEnabled) return;
    submitting = true;
    renderAuth();
    status("Üyelik oluşturuluyor…");
    const backup = $("signup-backup").checked;
    try {
      const { data, error } = await client.auth.signUp({
        email: $("signup-email").value.trim(),
        password: $("signup-password").value,
        options: { data: { x_notes_backup: backup } },
      });
      if (error) {
        status("Üyelik açılamadı. Adresini ve parola koşullarını kontrol et.");
        return;
      }
      if (data.session?.user.id) {
        try { localStorage.setItem("dc:xnotes:sync:" + data.session.user.id, String(backup)); } catch {}
      }
      resetSignupPassword();
      status(data.session ? "Hesabın hazır. Aynı hesapla X Notes, Dirav ve Nask’a giriş yapabilirsin." : "Üyelik oturumu açılamadı. Biraz sonra tekrar dene.");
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

  $("open-password").addEventListener("click", () => {
    expandMenu(false);
    changingPassword = true;
    renderAuth();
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
    changingPassword = false;
    renderAuth();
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
        changingPassword = false;
        renderAuth();
        resetNewPassword();
        $("user-menu-button").focus();
        status("Parola kaydedildi.");
      }
    } catch { status("Parola kaydedilemedi."); }
    finally { button.disabled = $("cancel-password").disabled = false; }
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
  accountStarted = true;
  await enableAccount(readiness);
}
async function setupProfile() {
  const form = $("account-profile");
  const edit = $("edit-account-profile");
  const cancel = $("cancel-profile");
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

  function restoreFields() {
    shown = state;
    edited = false;
    name.value = state?.profile?.name ?? "";
    image.value = "";
    photo = state?.profile?.photo ?? null;
    showPhoto(photo);
  }

  function setEditor(open) {
    form.hidden = !open;
    edit.setAttribute("aria-expanded", String(open));
  }

  const shared = await watchProfile(next => {
    const differentUser = next?.userId !== state?.userId;
    state = next;
    sharedProfile = next;
    paintIdentity();
    edit.disabled = !next?.ready;
    if (differentUser || !next?.ready) {
      setEditor(false);
      message("");
    }
    if (differentUser || !edited) restoreFields();
  }, () => message("Profil alınamadı. Sayfayı yenileyerek tekrar dene."));
  if (!shared) return;

  edit.addEventListener("click", () => {
    if (!form.hidden) { cancel.click(); return; }
    restoreFields();
    message("");
    setEditor(true);
    name.focus();
  });
  cancel.addEventListener("click", () => {
    restoreFields();
    message("");
    setEditor(false);
    edit.focus();
  });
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
    if (submit.disabled) return;
    const fields = [submit, cancel, name, image, remove, edit];
    for (const field of fields) field.disabled = true;
    try {
      const userId = shown?.userId;
      await shared.save({ name: name.value, photo }, shown);
      if (userId !== state?.userId) return;
      restoreFields();
      setEditor(false);
      message("Profil hesabına kaydedildi.");
    } catch (error) {
      if (state && shown?.userId === state.userId && shown?.head?.revision !== state.head?.revision) restoreFields();
      message(error.message || "Profil kaydedilemedi.");
    } finally {
      for (const field of fields) field.disabled = false;
      edit.disabled = !state?.ready;
      if (form.hidden && !edit.disabled) edit.focus();
    }
  });
  return shared;
}

async function enableAccount(readiness = available()) {
  if (!await readiness) throw Error("Hesap hizmeti şu anda kullanılamıyor.");
  checkingSession = false;
  connected = true;
  if ($("status").textContent === "Oturum kontrol ediliyor…") status("");
  renderAuth();
  void checkSignup();
}

const retryAccount = $("retry-account");
function openAccount() {
  retryAccount.hidden = true;
  const retry = accountStarted;
  if (!signedIn) {
    checkingSession = true;
    status("Oturum kontrol ediliyor…");
    renderAuth();
  }
  const opening = retry ? enableAccount() : start();
  void opening.then(async () => {
    if (!retry) return;
    status("");
    const watcher = await profileWatcher;
    await watcher?.refresh();
  }).catch(() => {
    checkingSession = false;
    renderAuth();
    status("Hesap hizmeti şu anda kullanılamıyor.");
    retryAccount.hidden = false;
  });
}
retryAccount.addEventListener("click", openAccount);
openAccount();
