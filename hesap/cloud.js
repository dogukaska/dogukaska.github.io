import { projectUrl, publishableKey } from "./config.js?v=1";
import { sessionStorageKey } from "./session.js?v=1";

const bucket = "dc-private-backups";
const partSize = 8 * 1024 * 1024;
export const configured = Boolean(projectUrl && publishableKey);
let clientPromise;
let readiness;

export function available() {
  if (!configured) return Promise.resolve(false);
  if (!readiness) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const options = { headers: { apikey: publishableKey }, cache: "no-store", signal: controller.signal };
    readiness = Promise.all([
      fetch(projectUrl + "/rest/v1/dc_backup_heads?select=revision&limit=0", options).then(response => response.json()),
      fetch(projectUrl + "/rest/v1/rpc/dc_backup_ready", options).then(async response => response.ok && await response.json() === true),
    ]).then(([error, ready]) => {
      // The installed table must explicitly deny anonymous access.
      return ready && error.code === "42501" && /dc_backup_heads/.test(error.message || "");
    }).catch(() => false).then(ready => {
      if (!ready) readiness = null;
      return ready;
    }).finally(() => {
      clearTimeout(timer);
      controller.abort();
    });
  }
  return readiness;
}

export function connect() {
  if (!configured) return Promise.resolve(null);
  clientPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("./vendor/supabase.js?v=2.120.0", import.meta.url);
    script.onload = () => {
      try {
        resolve(window.supabase.createClient(projectUrl, publishableKey, { auth: { flowType: "pkce", storageKey: sessionStorageKey } }));
      } catch (error) { reject(error); }
    };
    script.onerror = () => reject(Error("Hesap servisi açılamadı."));
    document.head.append(script);
  }).catch(error => { clientPromise = null; throw error; });
  return clientPromise;
}

export async function currentSession() {
  const client = await connect();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session;
}

export class BackupConflict extends Error {}

export function backups(client, userId, slot) {
  const objects = client.storage.from(bucket);
  const paths = (revision, parts) => Array.from({ length: parts }, (_, index) =>
    `${userId}/${slot}/${revision}/${String(index).padStart(3, "0")}`);

  async function head() {
    const { data, error } = await client.from("dc_backup_heads")
      .select("revision,parts,updated_at").eq("user_id", userId).eq("slot", slot).maybeSingle();
    if (error) throw error;
    return data;
  }

  async function read(saved, type = "application/octet-stream") {
    if (!saved?.parts) return null;
    const blobs = [];
    for (const path of paths(saved.revision, saved.parts)) {
      const { data, error } = await objects.download(path);
      if (error) throw error;
      blobs.push(data);
    }
    return new Blob(blobs, { type });
  }

  async function save(blob, expected) {
    const revision = crypto.randomUUID();
    const parts = blob ? Math.ceil(blob.size / partSize) : 0;
    if (parts > 128) throw Error("Bulut yedeği 1 GB sınırını aşıyor. Yerel kopyayı indirebilirsin.");
    const planned = paths(revision, parts);
    const uploaded = [];
    try {
      for (const [index, path] of planned.entries()) {
        const { error } = await objects.upload(path, blob.slice(index * partSize, (index + 1) * partSize), {
          contentType: "application/octet-stream", cacheControl: "0",
        });
        if (error) throw error;
        uploaded.push(path);
      }
    } catch (error) {
      if (uploaded.length) await objects.remove(uploaded).catch(() => {});
      throw error;
    }
    const { data, error } = await client.rpc("dc_commit_backup", {
      target_slot: slot, expected_revision: expected?.revision ?? null, next_revision: revision, next_parts: parts,
    });
    if (error) {
      // The server may have committed even when the response was interrupted.
      const saved = await head().catch(() => null);
      if (saved?.revision !== revision) throw error;
    } else if (!data) {
      if (uploaded.length) await objects.remove(uploaded).catch(() => {});
      throw new BackupConflict("Bulut kopyası başka bir cihazda değişti.");
    }
    if (expected?.parts) await objects.remove(paths(expected.revision, expected.parts)).catch(() => {});
    return { revision, parts };
  }

  return { head, read, save };
}
