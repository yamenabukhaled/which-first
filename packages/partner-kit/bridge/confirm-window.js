// The confirmation another site opens in our own window. The visitor sees our address,
// reads what will happen and decides here. The other site only gets the result.
import { el } from "../js/dom.js";
import { BRAND, CONFIRM_NOTE } from "../site-config.js";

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
    document.head.append(el("link", "", { rel: "icon", href: new URL("../logo.svg", import.meta.url).href }));
    const heading = el("h1", `${check.service}?`, { tabIndex: -1 });
    const confirm = el("button", "Confirm", { type: "button" });
    const cancel = el("button", "Cancel", { type: "button", className: "secondary" });
    const list = (title, items) => el("section", "", { className: "card" }, [
      el("h2", title),
      el("ul", "", {}, items.map((text) => el("li", text))),
    ]);
    const box = el("main", "", {}, [
      heading,
      el("p", `${this.caller} asked us to do this for you. ${CONFIRM_NOTE}`),
      el("div", "", { className: "exchange" }, [
        list("You hand over", check.uses.map(ConfirmWindow.useText)),
        list("You receive", check.issues.map((item) => item.name)),
      ]),
      el("div", "", { className: "actions" }, [confirm, cancel]),
      el("p", "This is a demo: nothing is stored and no document is checked.", { className: "note" }),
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
    const logo = el("img", "", { src: new URL("../logo.svg", import.meta.url).href, alt: "", width: 40, height: 40 });
    document.body.className = "confirming";
    document.body.append(
      el("header", "", { className: "site-header" }, [
        el("p", "", { className: "brand" }, [logo, BRAND]),
        el("span", location.host, { className: "address" }),
      ]),
      box,
    );
    heading.focus(); // Not a button, so a stray Enter confirms nothing.
  }

  static useText(use) {
    if (!use.instead_of) return use.name;
    return `${use.name}, instead of ${use.instead_of}. ${use.exception_notes}`.trim();
  }
}
