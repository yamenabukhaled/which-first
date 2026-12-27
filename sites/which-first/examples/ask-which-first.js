// Ask Which First? about any offices, from your own page. No AI and no key.
// Put this file next to the runtime/ folder that every agentified site has.
import { ActionBridgeClient } from "./runtime/action-transport.js";

/** Call it from a click: the visitor agrees to contact Which First?. */
export async function askWhichFirst(question, hub = "https://which-first.pages.dev") {
  const bridge = new ActionBridgeClient(`${hub}/bridge/action-bridge.html`, "Which First?");
  try {
    await bridge.connect(); // In a hidden frame. No window opens.
    return await bridge.request("execute", { name: "find_loops", args: question, requestId: crypto.randomUUID() });
  } catch (error) {
    return { ok: false, reason: error.message };
  } finally {
    bridge.dispose();
  }
}
