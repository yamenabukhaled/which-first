// What Stallwise's own assistant can read: the rules in the page's box.
import { App, HUB } from "./app.js";

export function registerActions(actions) {
  actions.register({
    name: "get_stall_rules",
    description: "Read what each office asks of a new food stall, accepts instead and gives, and what the visitor holds and wants, if known. Changes nothing. Call it before you ask which_first, and copy the rules from it.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => ({ ...App.question(), which_first_link: `${HUB}/` }),
  });
}
