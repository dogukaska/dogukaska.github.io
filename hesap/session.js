import { projectUrl } from "./config.js?v=1";

export const sessionStorageKey = projectUrl ? "sb-" + new URL(projectUrl).hostname.split(".")[0] + "-auth-token" : null;

export function hasStoredSession() {
  try { return Boolean(sessionStorageKey && localStorage.getItem(sessionStorageKey)); }
  catch { return false; }
}
