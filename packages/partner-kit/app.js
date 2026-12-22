// Starts the page. Other modules import App to use the same page object.
import { PartnerPage } from "./js/partner-page.js";
import { ServiceDesk } from "./js/desk.js";

export class App {
  static page = null;
}

try {
  App.page = new PartnerPage(await ServiceDesk.load());
  App.page.render();
} catch (error) {
  const box = document.querySelector("#page-error");
  box.textContent = "This page could not load its requirements. Reload to try again.";
  box.hidden = false;
  throw error;
}
