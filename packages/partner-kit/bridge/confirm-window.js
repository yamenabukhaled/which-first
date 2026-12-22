// The confirmation another site opens in our own window. The visitor sees our address,
// reads what will happen and decides here. The other site only gets the result.
import { el } from "../js/dom.js";
import { BRAND } from "../site-config.js";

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
    return new Promise((resolve) => this.show(check, resolve));
  }

  show(check, resolve) {
    document.title = `${BRAND}: confirm`;
    document.head.append(el("link", "", { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href }));
    const heading = el("h1", `${check.service}?`, { tabIndex: -1 });
    const confirm = el("button", "Confirm", { type: "button" });
    const cancel = el("button", "Cancel", { type: "button", className: "secondary" });
    const box = el("main", "", {}, [
      heading,
      el("p", `${this.caller} asked us to do this for you. This is a demo: nothing is stored and no document is checked.`),
      el("h2", "You hand over"),
      el("ul", "", {}, check.uses.map((use) => el("li", ConfirmWindow.useText(use)))),
      el("h2", "You receive"),
      el("ul", "", {}, check.issues.map((item) => el("li", item.name))),
      el("p", "", {}, [confirm, " ", cancel]),
    ]);
    const finish = (result, text) => {
      box.replaceChildren(el("h1", text), el("p", `You can close this window and go back to ${this.caller}.`));
      resolve(result);
    };
    confirm.addEventListener("click", () => {
      const result = this.desk.confirm(this.args.service_id, this.args.documents);
      finish(result, result.ok ? `Confirmed: ${result.reference}` : result.reason);
    });
    cancel.addEventListener("click", () => finish(
      { ok: false, reason: `The visitor cancelled in ${BRAND}'s window. Nothing was confirmed.` },
      "Cancelled",
    ));
    document.body.append(
      el("header", "", { className: "site-header" }, [el("p", BRAND, { className: "brand" })]),
      box,
    );
    heading.focus(); // Not a button, so a stray Enter confirms nothing.
  }

  static useText(use) {
    if (!use.instead_of) return use.name;
    return `${use.name}, instead of ${use.instead_of}. ${use.exception_notes}`.trim();
  }
}
