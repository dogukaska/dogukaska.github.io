import { connect, currentSession } from "./cloud.js?v=3";
import { hasStoredSession, sessionStorageKey } from "./session.js?v=1";

export async function watchCatalogAdmin(changed) {
  const client = await connect();
  if (!client) return;
  let userId;
  let revision = 0;

  function check(session) {
    const id = session?.user?.id;
    const request = ++revision;
    if (userId !== id || !id) changed(false);
    userId = id;
    if (!id) return;
    // Auth callbacks must return before Supabase processes another request.
    window.setTimeout(async () => {
      if (request !== revision) return;
      let allowed = false;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      try {
        const { data, error } = await client.rpc("dc_is_catalog_admin").abortSignal(controller.signal);
        allowed = !error && data === true;
      } catch {}
      finally { window.clearTimeout(timeout); }
      if (request === revision) changed(allowed);
    }, 0);
  }

  let initialEvent = false;
  client.auth.onAuthStateChange((_, session) => {
    initialEvent = true;
    check(session);
  });
  const session = await currentSession().catch(() => null);
  if (!initialEvent) check(session);
  window.addEventListener("storage", event => {
    if ((event.key === sessionStorageKey || event.key === null) && !hasStoredSession()) check(null);
  });
}
