// Starts the page. Other modules import App to use the same page object.
import { AssistantDrawer } from "./js/assistant-drawer.js";
import { AssistantSetup } from "./js/assistant-setup.js";
import { Checklist } from "./js/checklist.js";
import { HubPage } from "./js/hub-page.js";
import { Planner } from "./js/planner.js";
import { GOALS, PARTNERS, PRESETS } from "./site-config.js";

export class App {
  static validator = null; // js/validator-page.js sets this on validator.html.
  static page = new HubPage(new Planner(PARTNERS, GOALS, new Checklist(localStorage)), PRESETS);
}

AssistantDrawer.start();
AssistantSetup.start();
// validator.html has the assistant but no planner.
if (document.querySelector("#gate")) App.page.start();
