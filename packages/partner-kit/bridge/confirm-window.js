// The confirmation another site opens in our own window. The visitor sees our address,
// reads what will happen and decides here. The other site only gets the result.
import { el } from "../js/dom.js";
import { BRAND, CONFIRM_NOTE, FONTS } from "../site-config.js";

const CONFIRMED_TIME = 1000; // How long the confirmed state shows, in milliseconds.

export class ConfirmWindow {
  constructor(desk, args, callerOrigin) {
    this.desk = desk;
    this.args = args;
    this.caller = new URL(callerOrigin).host;
  }

  /**
   * @return {object|Promise<object>} A refusal at once, or a promise of the visitor's answer.
   */
  ask() {
    const check = this.desk.check(this.args.service_id, this.args.documents);
    if (!check.ok) return check;
    // Bringing what is still owed: refuse at once when it is not among the documents.
    if (this.args.completes && check.still_owed.length) return this.desk.confirm(this.args.service_id, this.args.documents, this.args.completes);
    return new Promise((resolve) => this.show(check, resolve));
  }

  show(check, resolve) {
    document.title = `${BRAND}: confirm`;
    for (const href of FONTS) document.head.append(el("link", "", { rel: "stylesheet", href }));
    // Our own styles come first, or the visitor sees a bare page for a moment. The fonts can wait.
    const styles = el("link", "", { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href });
    const styled = new Promise((done) => { for (const event of ["load", "error"]) styles.addEventListener(event, done); });
    document.head.append(styles);
    document.head.append(el("link", "", { rel: "icon", href: new URL("../logo.svg", import.meta.url).href }));
    const { completes } = this.args;
    const heading = el("h1", completes ? "Hand in the missing document?" : `${check.service}?`, { tabIndex: -1 });
    const confirm = el("button", `Confirm at ${BRAND}`, { type: "button" });
    const cancel = el("button", "Cancel", { type: "button", className: "secondary" });
    const row = (title, list) => el("div", "", {}, [el("dt", title), el("dd", "", {}, [list])]);
    const actions = el("div", "", { className: "actions" }, [cancel, confirm]);
    const note = el("p", "This is a demo: nothing is stored and no document is checked.", { className: "note" });
    const box = el("main", "", {}, [
      heading,
      el("p", `${this.caller} asked us to do this for you. ${CONFIRM_NOTE}`, { className: "lead" }),
      el("dl", "", { className: "card slip" }, [
        row("What you show", el("ul", "", {}, check.uses.map(ConfirmWindow.useItem))),
        completes
          ? row("What it completes", el("ul", "", { className: "earned" }, [el("li", `${check.service}, ${completes}`)]))
          : row("What you receive", el("ul", "", { className: "earned" }, check.issues.map((item) => el("li", item.name)))),
      ]),
      actions,
      note,
    ]);
    confirm.addEventListener("click", () => {
      const result = this.desk.confirm(this.args.service_id, this.args.documents, completes);
      if (result.ok) ConfirmWindow.showConfirmed(actions, note, result.reference, this.caller);
      // The other site closes this window when it gets the answer, so the visitor sees the
      // check first. If they close the window themselves, the answer goes out at once.
      const answer = () => resolve(result);
      window.addEventListener("pagehide", answer, { once: true });
      setTimeout(answer, result.ok ? CONFIRMED_TIME : 0);
    });
    cancel.addEventListener("click", () => {
      confirm.disabled = true;
      cancel.disabled = true;
      note.textContent = `Cancelled. You can close this window and go back to ${this.caller}.`;
      resolve({ ok: false, reason: `The visitor cancelled in ${BRAND}'s window. Nothing was confirmed.` });
    });
    const logo = el("img", "", { src: new URL("../logo.svg", import.meta.url).href, alt: "", width: 40, height: 40 });
    document.body.className = "confirming";
    const header = el("header", "", { className: "site-header" }, [
      el("p", "", { className: "brand" }, [logo, BRAND]),
      el("span", location.host, { className: "address" }),
    ]);
    styled.then(() => {
      document.body.append(header, box);
      heading.focus(); // Not a button, so a stray Enter confirms nothing.
    });
  }

  /** The buttons turn into the receipt, in the same place and at the same height. */
  static showConfirmed(actions, note, reference, caller) {
    const receipt = el("p", "", { className: "confirmed", tabIndex: -1 }, [
      el("span", "", { className: "tick" }),
      el("strong", "Confirmed"),
      el("span", reference, { className: "reference" }),
    ]);
    actions.replaceChildren(receipt);
    note.textContent = `Taking this back to ${caller}. You can close this window.`;
    receipt.focus(); // The pressed button is gone. This also reads the receipt out.
  }

  static useItem(use) {
    const item = el("li", use.name);
    if (use.instead_of) item.append(el("span", `Instead of ${use.instead_of}. ${use.exception_notes}`.trim(), { className: "note" }));
    return item;
  }
}
