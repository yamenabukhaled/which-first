// Starts the page. Other modules import App to use the same page object.
import { Checklist } from "./js/checklist.js";
import { HubPage } from "./js/hub-page.js";
import { Planner } from "./js/planner.js";
import { GOALS, PARTNERS, PRESETS } from "./site-config.js";

export class App {
  static page = new HubPage(new Planner(PARTNERS, GOALS, new Checklist(localStorage)), PRESETS);
}

App.page.start();
