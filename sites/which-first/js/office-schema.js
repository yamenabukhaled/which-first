// How an office's service is described in an action's arguments. The page's own assistant uses
// it (site-actions.js), and so do other sites (bridge/bridge-actions.js).

export const text = (description, maxLength = 80) => ({ type: "string", minLength: 1, maxLength, description });
export const object = (properties, required) => ({ type: "object", additionalProperties: false, properties, required });

/** One thing people get done at an office: what they bring, what is accepted instead, what they leave with. */
export const SERVICE = {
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
          owed_within_days: { type: "integer", minimum: 0, maximum: 3650, description: "Only when the visitor said the replaced document must still be brought later: within how many days. 0 removes a deadline." },
        }, ["document"]),
      },
    }, ["document"]),
  },
  gives: { type: "array", minItems: 1, maxItems: 15, items: text("A document's name."), description: "Documents people leave with." },
  condition: text("A condition on the whole service, if the visitor gave one.", 300),
};
export const SERVICE_REQUIRED = ["name", "needs", "gives"];
