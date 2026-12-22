// Connects the page's own functions to the agent runtime. Each one becomes website_<name>.
import { App } from "./app.js";
import { actionDefinitions } from "./js/action-definitions.js";

export function registerActions(actions) {
  const define = actionDefinitions(App.page.desk.serviceIds());
  actions.register({ ...define.requirements, execute: () => App.page.getState() });
  actions.register({ ...define.check, execute: (args) => App.page.check(args) });
  actions.register({ ...define.confirm, execute: (args) => App.page.confirm(args) });
}
