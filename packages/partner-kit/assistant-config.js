// This site's words for the assistant, used by site.js.
import { App } from "./app.js";
import { BRAND } from "./site-config.js";

export const GREETING = `I can tell you what ${BRAND} needs, what we accept instead, and confirm a service once you say go.`;

export const DIALOGS = {
  confirm_service: {
    title: "Confirm this with us?",
    sentence: `${BRAND} will confirm the service below with these documents.`,
    confirm: "Confirm the service",
    decline: "Don't confirm",
  },
};

/** The readable details for the dialog, or {refusal} when our own rules say no. */
export function reviewDetails(action, args) {
  const check = App.page.check(args);
  if (!check.ok) return { refusal: check.reason };
  return {
    Service: check.service,
    "You hand over": check.uses.map((use) => (use.instead_of ? `${use.name} (instead of ${use.instead_of})` : use.name)).join(", "),
    ...(args.completes ? { Completes: args.completes } : { "You receive": check.issues.map((item) => item.name).join(", ") }),
    ...(check.still_owed.length && { "Still owed": check.still_owed.map((item) => `${item.name}, within ${item.within_days} days`).join(", ") }),
  };
}
