// The plan as plain text, to paste into a message or print. No DOM in here.
import { shortName } from "./graph-scene.js";
import { conditionText } from "./requires-json/conditions.js";
import { readableDay } from "./receipts.js";

/**
 * @param {Planner} planner With its rules loaded.
 * @return {string} The steps in order, with what to bring, what you get and what you still owe.
 */
export function planText(planner) {
  const name = (id) => shortName(planner.documentName(id));
  const steps = planner.plan().steps.flatMap((step, index) => {
    const partner = planner.partnerOf(step.service);
    return [
      `${index + 1}. ${partner.name}: ${planner.graph.services.get(step.service).name}`,
      `   Bring: ${step.uses.map((use) => name(use.document)).join(", ") || "nothing"}`,
      ...step.uses.filter((use) => use.substitute).map((use) => (
        `   ${name(use.document)} replaces ${name(use.askedFor)}. ${conditionText(use.note, use.owedWithinDays, name(use.askedFor))}`.trimEnd()
      )),
      `   You get: ${step.issues.map(name).join(", ")}`,
      `   ${partner.origin}/`,
      "",
    ];
  });
  const promises = planner.promises().map((promise) => {
    const when = promise.due ? `by ${readableDay(promise.due)}` : `within ${promise.withinDays} days of step ${promise.step}`;
    return `- Bring the ${name(promise.document)} to ${planner.partnerOf(promise.service).name} ${when}.`;
  });
  return [
    ...(steps.length ? ["My paperwork, in the order that works:", "", ...steps] : []),
    ...(promises.length ? ["Still owed, because an office made an exception:", ...promises, ""] : []),
    "Made with Which First? A demo: the offices and rules are made up.",
  ].join("\n");
}
