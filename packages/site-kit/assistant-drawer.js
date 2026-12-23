// The assistant's slide-over drawer, on both of the hub's pages. The panel is always in the
// page, so the runtime starts as usual. While the drawer is closed it is only hidden.
const REOPEN_KEY = "which-first.reopen-assistant";
const QUESTION_KEY = "which-first.question";
const FOLD_TIME = 260; // How long a closed part takes to open, in theme.css.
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
      if (event.target.closest("#ns-apply, [id^='ns-connect-']")) {
        AssistantDrawer.remember(true);
        AssistantDrawer.keepQuestion();
      }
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

  /**
   * Open the assistant with a question in its box. The visitor reads it and presses Send.
   * Without a key, open the settings too and go to the key field first.
   */
  static ask(text) {
    AssistantDrawer.open();
    const input = find("#ns-input");
    if (!input) return;
    AssistantDrawer.fill(text);
    if (find("#assistant-status").dataset.state !== "needs-key") {
      input.focus({ preventScroll: true });
      return;
    }
    const settings = find("details.ns-settings");
    settings.open = true;
    find("#ns-key").focus({ preventScroll: true });
    find("#ns-profile-hint").className = "ns-hint";
    find("#ns-profile-hint").textContent = "Your question is in the box above. Save a key to send it.";
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    setTimeout(() => settings.scrollIntoView({ block: "nearest", behavior }), FOLD_TIME);
  }

  static fill(text) {
    const input = find("#ns-input");
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** Saving a key reloads the page. Keep the unsent question in this tab until then. */
  static keepQuestion() {
    try {
      sessionStorage.setItem(QUESTION_KEY, find("#ns-input").value);
    } catch { /* Storage is blocked. The visitor types the question again. */ }
  }

  static restoreQuestion() {
    try {
      const text = sessionStorage.getItem(QUESTION_KEY);
      sessionStorage.removeItem(QUESTION_KEY);
      if (text) AssistantDrawer.fill(text);
    } catch { /* As above. */ }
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
