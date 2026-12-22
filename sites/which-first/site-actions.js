// Connects the page's own functions to the agent runtime. Each one becomes website_<name>.
import { App } from "./app.js";

const documentIds = (description) => ({
  type: "array",
  maxItems: 30,
  items: { type: "string", minLength: 1, maxLength: 64 },
  description,
});

export function registerActions(actions) {
  actions.register({
    name: "get_plan",
    description: "Read the visitor's checklist, the step-by-step order this page worked out, whether it is blocked and what would unblock it, the loops between offices, where each can break, and each office's link. Changes nothing. Call it before answering anything about documents or order, and again in each turn that needs it. The order is computed by the page: report it, never work out your own.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.planner.describe(),
  });
  actions.register({
    name: "update_checklist",
    description: "Tick or untick documents on the visitor's checklist. Call it only when the visitor says what they have or no longer have, or when an office has confirmed a service and issued documents. Call website_get_plan first for the ids. The browser asks the visitor to confirm. Returns the new plan.",
    // The visitor can undo this, so "write" would describe it better. But the runtime runs
    // a "write" without asking, and the spec (section 3.1) wants every write shown first.
    effect: "irreversible",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        add: documentIds("Ids of documents the visitor now has."),
        remove: documentIds("Ids of documents the visitor does not have after all."),
      },
    },
    execute: (args) => App.page.change(args),
  });
}
