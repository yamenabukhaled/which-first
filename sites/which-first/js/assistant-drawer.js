// The assistant's slide-over drawer, on both of the hub's pages. The panel is always in the
// page, so the runtime starts as usual. While the drawer is closed it is only hidden.
const REOPEN_KEY = "which-first.reopen-assistant";
const find = (selector) => document.querySelector(selector);

export class AssistantDrawer {
  static start() {
    find("#assistant-open").addEventListener("click", () => AssistantDrawer.open());
    find("#assistant-close").addEventListener("click", () => AssistantDrawer.close());
    find("#assistant-scrim").addEventListener("click", () => AssistantDrawer.close());
    document.addEventListener("keydown", (event) => {
      // Escape in a dialog on top of the drawer closes only that dialog.
      if (event.key === "Escape" && AssistantDrawer.isOpen() && !find("dialog[open]")) AssistantDrawer.close();
    });

    // Saving a key makes the runtime reload the page. Come back to the open drawer then,
    // and only then.
    find("#assistant-drawer").addEventListener("click", (event) => {
      if (event.target.closest("#ns-apply, [id^='ns-connect-']")) AssistantDrawer.remember(true);
    });
    if (AssistantDrawer.remember(false)) AssistantDrawer.open();
  }

  static isOpen() {
    return document.documentElement.classList.contains("assistant-open");
  }

  static open() {
    AssistantDrawer.set(true);
    find("#assistant-close").focus({ preventScroll: true });
  }

  static close() {
    AssistantDrawer.set(false);
    AssistantDrawer.remember(false); // A key that was refused causes no reload.
    find("#assistant-open").focus({ preventScroll: true });
  }

  /** The page behind the open drawer, or else the drawer, cannot be reached. */
  static set(open) {
    document.documentElement.classList.toggle("assistant-open", open);
    find("#assistant-open").setAttribute("aria-expanded", String(open));
    find("#assistant-drawer").inert = !open;
    for (const part of document.querySelectorAll("body > :is(header, main, footer)")) part.inert = open;
  }

  /** Set the "reopen after the reload" note for this tab, and return what it was. */
  static remember(value) {
    try {
      const before = sessionStorage.getItem(REOPEN_KEY) === "1";
      if (value) sessionStorage.setItem(REOPEN_KEY, "1");
      else sessionStorage.removeItem(REOPEN_KEY);
      return before;
    } catch {
      return false; // Storage is blocked. The visitor opens the drawer again by hand.
    }
  }
}
