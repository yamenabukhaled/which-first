// This site's words for the assistant, used by site.js.
import { App } from "./app.js";

// app.js runs first, so the page is known: only validator.html has the office form.
export const GREETING = document.querySelector("#form")
  ? "Tell me about an office in your own words, and I can fill in the form. I can also explain a loop and try a change that opens it. You approve every change first."
  : "I can explain your order of steps, say why you are stuck, and ask each office what it accepts instead. You approve every contact first.";

export const DIALOGS = {
  update_checklist: {
    title: "Update your checklist?",
    sentence: "The assistant wants to change which documents are ticked. You can change them back at any time.",
    confirm: "Update the checklist",
    decline: "Leave it as it is",
  },
  save_office: {
    title: "Save this office?",
    sentence: "The assistant wrote this from your words. Check it before it goes on the page. You can undo it.",
    confirm: "Save the office",
    decline: "Leave it out",
  },
  change_rule: {
    title: "Try this rule change?",
    sentence: "It changes the office on this page only. It is a suggestion until the office agrees. You can undo it.",
    confirm: "Try the change",
    decline: "Keep the rule",
  },
};

/** The readable details for the dialog, or {refusal} when the page would refuse. */
export function reviewDetails(action, args) {
  if (action === "save_office" || action === "change_rule") {
    if (!App.validator) return { refusal: "The visitor is not on the validator page, so there is no office to change." };
    return action === "save_office" ? App.validator.reviewOffice(args) : App.validator.reviewRule(args);
  }
  if (App.validator) return { refusal: "The visitor is on the validator page. The checklist is on the planner page." };
  const { planner } = App.page;
  const check = planner.checkChange(args);
  if (!check.ok) return { refusal: check.reason };
  const names = (ids) => ids.map((id) => planner.documentName(id)).join(", ");
  const details = {};
  const report = args.confirmed && planner.checkReport(args.confirmed);
  if (args.add?.length) details.Tick = names(args.add);
  if (args.remove?.length) details.Untick = names(args.remove);
  if (report) details.Receipt = `${planner.graph.services.get(report.key).name}, ${args.confirmed.reference}`;
  const onWord = planner.onWord(args.add || [], report?.key);
  if (onWord.length) details["Only on your word"] = `${names(onWord)}. No office confirmed this here.`;
  return details;
}
