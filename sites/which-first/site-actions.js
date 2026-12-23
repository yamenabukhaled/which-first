// Connects the page's own functions to the agent runtime. Each one becomes website_<name>.
import { App } from "./app.js";

const documentIds = (description) => ({
  type: "array",
  maxItems: 30,
  items: { type: "string", minLength: 1, maxLength: 64 },
  description,
});
const text = (description, maxLength = 80) => ({ type: "string", minLength: 1, maxLength, description });
const object = (properties, required) => ({ type: "object", additionalProperties: false, properties, required });

// Both pages offer every action, because they share one agent network. An action that belongs
// to the other page says so, and the assistant gives the visitor the link.
const link = (page) => new URL(page, import.meta.url).href;
const elsewhere = (page, note) => ({ ok: false, page, reason: note });
const onPlannerOnly = () => elsewhere("validator", `The visitor is on the validator page. For its offices and loops, ask rules_editor. The checklist and the three demo offices are on the planner page: ${link("./")}`);
const onValidatorOnly = () => elsewhere("planner", `The visitor is on the planner page. Describing their own offices happens on the validator page: ${link("validator.html")}`);

export function registerActions(actions) {
  actions.register({
    name: "get_plan",
    description: "Read the visitor's checklist, the step-by-step order this page worked out, whether it is blocked and what would unblock it, the loops between offices, where each can break, and each office's link. Changes nothing. Call it before answering anything about documents or order, and again in each turn that needs it. The order is computed by the page: report it, never work out your own.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => (App.validator ? onPlannerOnly() : { page: "planner", ...App.page.planner.describe() }),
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
    execute: (args) => (App.validator ? onPlannerOnly() : App.page.change(args)),
  });
  actions.register({
    name: "get_offices",
    description: "Read the validator page: each office the visitor described, with what it needs, accepts instead and gives, what is unfinished, the loops between them, the changes that open a loop, and documents no office there gives. Changes nothing. Call it before answering, and again in each turn that needs it. The page finds the loops and tries the changes: report them, never work out your own.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.validator?.describe() || onValidatorOnly(),
  });
  actions.register({
    name: "save_office",
    description: "Add one office to the validator page, or replace the one with the same name. Give the whole office, not only what changed: what is left out is removed. Use only what the visitor said. For a document that is already on the page, use its exact name. The browser shows the visitor the office and asks them to confirm. Returns the page's new result.",
    effect: "irreversible", // As above: the visitor can undo it, but must see it first.
    inputSchema: object({
      office: text("The office's name."),
      services: {
        type: "array",
        minItems: 1,
        maxItems: 10,
        description: "What people get done there.",
        items: object({
          name: text("What people come for, such as: Get a library card."),
          needs: {
            type: "array",
            maxItems: 15,
            description: "Documents people must bring. All are needed. May be empty.",
            items: object({
              document: text("The document's name."),
              accepts_instead: {
                type: "array",
                maxItems: 10,
                description: "Documents that replace this one. Any one is enough.",
                items: object({
                  document: text("The document's name."),
                  condition: text("The office's condition for accepting it, if the visitor gave one.", 300),
                }, ["document"]),
              },
            }, ["document"]),
          },
          gives: { type: "array", minItems: 1, maxItems: 15, items: text("A document's name."), description: "Documents people leave with." },
          condition: text("A condition on the whole service, if the visitor gave one.", 300),
        }, ["name", "needs", "gives"]),
      },
    }, ["office", "services"]),
    execute: (args) => App.validator?.saveOffice(args) || onValidatorOnly(),
  });
  actions.register({
    name: "change_rule",
    description: "Try one rule change that opens a loop on the validator page: an office asks for another document first and still accepts the old one. Use a change from website_get_offices, or for places_for_a_new_rule a document the visitor named. Call it only when the visitor chose the change. The browser asks them to confirm. Returns the page's new result.",
    effect: "irreversible",
    inputSchema: object({
      office: text("The office that changes its rule."),
      ask_first: text("The document it should ask for first."),
      instead_of: text("The document it asks for now."),
    }, ["office", "ask_first", "instead_of"]),
    execute: (args) => App.validator?.changeRule(args) || onValidatorOnly(),
  });
}
