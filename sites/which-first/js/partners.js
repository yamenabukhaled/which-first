// Everything that contacts a partner site directly, without an AI model.
// Call these only after the visitor has agreed: the page's buttons are that agreement.
import { validateRequires } from "./requires-json/validate.js";

const TIMEOUT_MS = 10000;
const MAX_CHARACTERS = 200000;

/**
 * Read and check one partner's published requires.json.
 *
 * @param {object} partner An entry of PARTNERS in site-config.js.
 * @return {Promise<object>} The valid file.
 */
export async function loadRequires(partner) {
  const response = await fetch(`${partner.origin}/requires.json`, {
    credentials: "omit",
    redirect: "error", // A redirect could lead to a site the visitor did not agree to.
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => { throw new Error("the site did not answer. It may be offline"); });
  if (!response.ok) throw new Error(`it answered ${response.status}`);
  const text = await response.text();
  if (text.length > MAX_CHARACTERS) throw new Error("its file is too large");
  const file = JSON.parse(text);
  const errors = validateRequires(file);
  if (errors.length) throw new Error(`its file is not valid (${errors[0]})`);
  if (file.organization.id !== partner.organization) {
    throw new Error(`its file is for "${file.organization.id}", not "${partner.organization}"`);
  }
  return file;
}

/**
 * Ask a partner to confirm a service, in the partner's own window, through the runtime's
 * action bridge. Call it directly from a click, or the browser blocks the window.
 *
 * @param {string} completes The reference this completes, when the visitor brings what is still owed.
 * @return {Promise<object>} The partner's result: {ok: true, reference, issues} or a refusal.
 */
export async function confirmWithPartner(partner, serviceId, documents, completes = "") {
  // The chat has already told the runtime's own copy of this module to ask for a second
  // click inside the chat. "?direct" loads a separate copy that opens the window at once.
  const { ActionBridgeClient, setActionWindowPrompt } = await import("../runtime/action-transport.js?direct");
  setActionWindowPrompt(async ({ url }) => {
    const popup = window.open(url, "_blank", "popup,width=700,height=650");
    if (!popup) throw new Error("Your browser blocked the window. Allow pop-ups for this page, then try again.");
    return popup;
  });
  const bridge = new ActionBridgeClient(`${partner.origin}/bridge/action-bridge.html`, partner.name);
  try {
    await bridge.connect(true);
    return await bridge.request("execute", {
      name: "confirm_service",
      args: { service_id: serviceId, documents, ...(completes && { completes }) },
      requestId: crypto.randomUUID(),
      slyData: {},
    });
  } finally {
    bridge.dispose();
  }
}
