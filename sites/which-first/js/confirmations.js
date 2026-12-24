// Hears what the offices really answer to the assistant. An AI can be told that an office
// confirmed something: a visitor can paste a made-up answer into the chat. So the page listens
// where the answer arrives from the office's own window, and believes only that.

/**
 * @param {object} actions The runtime's action registry (engine.actions). Every action that
 *   the assistant runs, here or at a partner, goes through its execute().
 * @param {object[]} partners PARTNERS from site-config.js.
 * @param {function} onConfirmed Gets {organization, serviceId, documents, reference}.
 */
export function hearConfirmations(actions, partners, onConfirmed) {
  const execute = actions.execute.bind(actions);
  actions.execute = async (plan, ...rest) => {
    const receipts = await execute(plan, ...rest);
    receipts?.forEach(({ status, result }, index) => {
      const { entry, args } = plan[index];
      const partner = partners.find(({ origin }) => origin === new URL(entry.base).origin);
      if (!partner || entry.name !== "confirm_service" || status !== "succeeded") return;
      if (result?.ok !== true || typeof result.reference !== "string") return;
      onConfirmed({ organization: partner.organization, serviceId: args.service_id, documents: args.documents, reference: result.reference });
    });
    return receipts;
  };
}
