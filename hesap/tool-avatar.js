import { bindPortraits } from "./portrait.js?v=1";

function attach() {
  const actions = document.querySelector("[data-dc-account-host], .page-actions, #page-actions");
  if (!actions || actions.querySelector(".dc-tool-account")) return;
  const account = document.createElement("a");
  account.className = "dc-tool-account";
  account.href = "/hesap/";
  account.title = "Hesabım";
  account.setAttribute("aria-label", "Hesabım");
  account.setAttribute("data-dc-portrait", "");
  account.innerHTML = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1.5a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4V20"/></svg>';
  actions.append(account);
  bindPortraits([account]);
}

if (document.readyState === "complete") attach();
else document.addEventListener("DOMContentLoaded", attach, { once: true });
