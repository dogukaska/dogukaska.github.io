import { pack, unpack } from "./archive.js?v=2";
import { changes, snapshot, checkpoint, replaceSnapshot, recoveryCopies } from "./store.js?v=5";

const $ = id => document.getElementById(id);
const message = text => $("backup-status").textContent = text;
const isEmpty = data => Object.values(data).every(rows => !rows.length);

function download(archive) {
  const url = URL.createObjectURL(archive);
  const link = document.createElement("a");
  link.href = url;
  link.download = "x-notes-" + new Date().toISOString().slice(0, 10) + ".xnotes";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function setupBackup({ canRestore, restored }) {
  const dialog = $("backup-dialog");
  let user, cloud, timer, latest;
  let optedIn = false;
  let working = false;
  const active = $("backup-active");
  const fromCloud = $("backup-restore-cloud");
  const controls = [$("backup-sync"), fromCloud, $("backup-download"), $("backup-restore-file"), active];

  function update() {
    for (const control of controls) control.disabled = working;
    $("backup-restore-file").disabled = working || !$("backup-file").files.length;
    active.checked = optedIn;
    fromCloud.hidden = !latest?.parts;
    for (const label of document.querySelectorAll("[data-storage-state]")) {
      label.textContent = !user ? "Notların bu tarayıcıda saklanır."
        : optedIn ? "Otomatik bulut yedekleme açık." : "Bu cihazda otomatik yedekleme kapalı.";
    }
  }

  async function recovery() {
    const copies = await recoveryCopies();
    $("backup-recovery").replaceChildren(...copies.map(copy => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button secondary";
      button.textContent = "Kurtarma kopyasını indir · " + new Date(copy.date).toLocaleString("tr");
      button.addEventListener("click", () => download(pack(copy.data)));
      return button;
    }));
  }

  async function run(action, current = () => true) {
    if (working) return;
    working = true;
    update();
    try { await action(); }
    catch (error) {
      if (!current()) return;
      if (error instanceof BackupConflict) message("Yerel ve bulut kopyaları farklı. Önce bu cihazın yedeğini indirebilir veya bulut kopyasını açabilirsin.");
      else message(error instanceof Error ? error.message : "Yedekleme tamamlanamadı. Yerel notların bu cihazda.");
    } finally {
      working = false;
      update();
    }
  }

  class BackupConflict extends Error {}

  async function install(acquired, expected, options) {
    if (!canRestore()) throw Error("Yedek açılmadan önce not veya profil düzenlemeyi bitir.");
    await replaceSnapshot(acquired, expected, options);
    await restored();
    await recovery();
  }

  async function synchronize(forceRestore = false) {
    const account = user;
    const storage = cloud;
    if (!account || !storage) return;
    await run(async () => {
      message("Bulut kopyası kontrol ediliyor…");
      const { data, revision, owner, checkpoint: last } = await snapshot(account.id);
      if (owner && owner !== account.id) throw Error("Bu tarayıcıdaki notlar başka bir hesaba bağlı. Bu hesabı ayrı bir tarayıcı profilinde kullan.");
      if (account !== user) return;
      const remote = await storage.head();
      if (account !== user) return;
      latest = remote;
      const changedHere = !last || last.local !== revision;
      const changedThere = Boolean(remote && (!last || last.remote !== remote.revision));
      const mustRestore = forceRestore || (changedThere && (!changedHere || isEmpty(data)));
      if (mustRestore) {
        if (!remote?.parts) throw Error("Açılacak bulut kopyası bulunamadı.");
        const backup = await unpack(await storage.read(remote));
        if (account !== user) return;
        await install(backup, revision, { userId: account.id, remote: remote.revision, preserve: forceRestore });
        if (account === user) message("Bulut kopyası açıldı.");
      } else if (changedHere && changedThere) {
        throw new BackupConflict();
      } else if (changedHere || !remote) {
        if (isEmpty(data) && !remote) { message("Yedeklenecek not yok."); return; }
        message("Bulut yedeği yazılıyor…");
        try {
          const saved = await storage.save(pack(data), remote);
          if (account !== user) return;
          latest = saved;
          await checkpoint(account.id, revision, saved.revision);
        } catch (error) {
          if (error instanceof CloudConflict) throw new BackupConflict();
          throw error;
        }
        if (account === user) message("Notların buluta yedeklendi.");
      } else message("Bulut yedeğin güncel.");
    }, () => account === user);
  }

  let CloudConflict;
  function queue() {
    if (!optedIn || document.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => synchronize(), 1800);
  }

  for (const button of document.querySelectorAll("[data-backup]")) button.addEventListener("click", () => {
    if ($("profile-drawer").open) $("profile-drawer").close();
    dialog.showModal();
    recovery().catch(() => {});
    const accountCloud = cloud;
    if (accountCloud) accountCloud.head().then(head => {
      if (accountCloud === cloud) { latest = head; update(); }
    }).catch(() => {});
  });
  $("backup-download").addEventListener("click", () => run(async () => {
    download(pack((await snapshot()).data));
    message("Yerel yedek indirildi.");
  }));
  $("backup-file").addEventListener("change", update);
  $("backup-restore-file").addEventListener("click", () => run(async () => {
    const { revision } = await snapshot();
    const data = await unpack($("backup-file").files[0]);
    await install(data, revision, { preserve: true });
    message("Dosyadaki notlar açıldı.");
  }));
  active.addEventListener("change", () => {
    if (!user) return;
    optedIn = active.checked;
    try { localStorage.setItem("dc:xnotes:sync:" + user.id, String(optedIn)); } catch {}
    if (optedIn) synchronize();
    else { clearTimeout(timer); message("Otomatik eşitleme kapalı."); }
  });
  $("backup-sync").addEventListener("click", () => synchronize());
  fromCloud.addEventListener("click", () => synchronize(true));
  changes.addEventListener("change", queue);
  window.addEventListener("focus", queue);
  window.addEventListener("online", queue);
  document.addEventListener("visibilitychange", queue);
  setInterval(queue, 60000);
  update();

  import("/hesap/cloud.js?v=3").then(async module => {
    if (!await module.available()) {
      $("backup-unavailable").hidden = false;
      return;
    }
    CloudConflict = module.BackupConflict;
    const client = await module.connect();
    const setUser = session => {
      if ((session?.user.id ?? null) === (user?.id ?? null)) return;
      clearTimeout(timer);
      message("");
      user = session?.user ?? null;
      cloud = user ? module.backups(client, user.id, "notes") : null;
      latest = null;
      optedIn = false;
      if (user) {
        const accountId = user.id;
        const key = "dc:xnotes:sync:" + accountId;
        let preference = null;
        try { preference = localStorage.getItem(key); } catch {}
        optedIn = preference === "true";
        if (preference === null && user.user_metadata?.x_notes_backup === true) {
          snapshot(accountId).then(({ data, owner }) => {
            if (accountId !== user?.id) return;
            try { if (localStorage.getItem(key) !== null) return; } catch {}
            // A device with existing unlinked notes requires its own explicit choice.
            optedIn = owner === accountId || (!owner && isEmpty(data));
            update();
            queue();
          }).catch(() => {});
        }
      }
      $("backup-login").hidden = Boolean(user);
      $("backup-account").hidden = !user;
      $("backup-email").textContent = user?.email ?? "";
      update();
      queue();
    };
    let received = false;
    client.auth.onAuthStateChange((_, session) => { received = true; setUser(session); });
    const initial = await module.currentSession();
    if (!received) setUser(initial);
  }).catch(() => { $("backup-unavailable").hidden = false; });
}
