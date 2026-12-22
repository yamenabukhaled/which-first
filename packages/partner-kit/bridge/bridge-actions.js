// What this site shares with other agent sites. The runtime's bridge page loads this file
// on our own origin, in a hidden frame for reads and in a visible window for confirmations.
import { actionDefinitions } from "../js/action-definitions.js";
import { ServiceDesk } from "../js/desk.js";
import { CONFIRM_CALLERS } from "../site-config.js";
import { ConfirmWindow } from "./confirm-window.js";

// The two reads return only what requires.json already publishes to every site.
const EVERY_SITE = ["*"];

export async function registerActions(actions) {
  const desk = await ServiceDesk.load();
  const define = actionDefinitions(desk.serviceIds());
  actions.register({
    ...define.requirements,
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    execute: () => ({ ...desk.requirements(), page: new URL("../", import.meta.url).href }),
  });
  actions.register({
    ...define.check,
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    execute: (args) => desk.check(args.service_id, args.documents),
  });
  actions.register({
    ...define.confirm,
    availability: "bridge",
    // Only the exact sites we work with may ask for a confirmation. Never "*".
    callerOrigins: CONFIRM_CALLERS,
    // Our window below shows the request and asks, so the bridge skips its generic dialog.
    confirmsInWindow: true,
    execute: (args, context) => new ConfirmWindow(desk, args, context.callerOrigin).ask(),
  });
}
