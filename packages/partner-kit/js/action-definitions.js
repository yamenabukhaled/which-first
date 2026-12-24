// The three actions this site offers, described once. The page's own assistant uses them
// through site-actions.js, and other sites use them through bridge/bridge-actions.js.

/**
 * @param {string[]} serviceIds The site's real service ids, so a model cannot invent one.
 * @return {object} Action definitions without "execute", by short name.
 */
export function actionDefinitions(serviceIds) {
  const request = {
    type: "object",
    additionalProperties: false,
    required: ["service_id", "documents"],
    properties: {
      service_id: { type: "string", enum: serviceIds, description: "Service id from website_get_requirements." },
      documents: {
        type: "array",
        minItems: 1,
        maxItems: 30,
        items: { type: "string", minLength: 1, maxLength: 64 },
        description: "Document ids the visitor says they hold, such as photo_id. Use the ids from website_get_requirements. Never add one the visitor did not mention.",
      },
    },
  };
  const confirmation = {
    ...request,
    properties: {
      ...request.properties,
      completes: { type: "string", minLength: 1, maxLength: 40, description: "Only when the visitor now brings a document that was still owed: the reference of that earlier confirmation." },
    },
  };
  return {
    requirements: {
      name: "get_requirements",
      description: "Read what each service needs, what is accepted instead with its exception notes, and what is issued, with ids. Changes nothing. Call it before answering any question about documents, substitutes or exceptions, and again in each turn that needs it.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
    },
    check: {
      name: "check_documents",
      description: "Check whether the documents a visitor holds are enough for one service, which substitutes would be used and what is missing. Changes nothing. Call website_get_requirements first for the ids.",
      effect: "read",
      inputSchema: request,
    },
    confirm: {
      name: "confirm_service",
      description: "Confirm one service with the documents the visitor holds. Call it only when the visitor asks to go ahead, after website_get_requirements. The visitor reviews and confirms it in this site's own dialog or window, so do not ask again in chat. Returns a reference and the ids of the documents issued, what is still owed later, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: confirmation,
    },
  };
}
