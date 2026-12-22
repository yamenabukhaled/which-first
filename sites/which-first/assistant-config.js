// This site's words for the assistant, used by site.js.
import { App } from "./app.js";

export const GREETING = "I can explain your order of steps, say why you are stuck, and ask each office what it accepts instead. You approve every contact first.";

export const DIALOGS = {
  update_checklist: {
    title: "Update your checklist?",
    sentence: "The assistant wants to change which documents are ticked. You can change them back at any time.",
    confirm: "Update the checklist",
    decline: "Leave it as it is",
  },
};

/** The readable details for the dialog, or {refusal} when the page would refuse. */
export function reviewDetails(action, args) {
  const { planner } = App.page;
  const check = planner.checkChange(args);
  if (!check.ok) return { refusal: check.reason };
  const names = (ids) => ids.map((id) => planner.documentName(id)).join(", ");
  const details = {};
  if (args.add?.length) details.Tick = names(args.add);
  if (args.remove?.length) details.Untick = names(args.remove);
  return details;
}
