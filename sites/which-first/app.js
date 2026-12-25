// Starts the page. Other modules import App to use the same page object.
import { AssistantDrawer } from "./js/assistant-drawer.js";
import { AssistantSetup } from "./js/assistant-setup.js";
import { Checklist } from "./js/checklist.js";
import { hearConfirmations } from "./js/confirmations.js";
import { HubPage } from "./js/hub-page.js";
import { Mascot } from "./js/mascot.js";
import { Planner } from "./js/planner.js";
import { GOALS, PARTNERS, PRESETS } from "./site-config.js";

export class App {
  static validator = null; // js/validator-page.js sets this on validator.html.
  static page = new HubPage(new Planner(PARTNERS, GOALS, new Checklist(localStorage)), PRESETS);
}

document.addEventListener("assistant-ready", ({ detail }) => {
  hearConfirmations(detail.engine.actions, PARTNERS, (confirmation) => {
    App.page.planner.hear(confirmation);
    Mascot.react("happy"); // An office really confirmed something.
  });
});
AssistantDrawer.start();
AssistantSetup.start();
Mascot.start();
// validator.html has the assistant but no planner.
if (document.querySelector("#gate")) App.page.start();
else Mascot.hang(document.querySelector(".hat"));
