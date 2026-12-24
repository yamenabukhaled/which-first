// The partner site's page: one card per service. The visitor ticks what they have, sees
// what is still needed, and confirms. Every word about documents comes from requires.json.
import { el } from "./dom.js";

const START = "Tick what you have.";
const READY = "That is everything we need.";

export class PartnerPage {
  constructor(desk) {
    this.desk = desk;
    this.receipts = [];
    this.cards = new Map(); // Service id to the parts of its card that change.
  }

  render() {
    document.querySelector("#services").replaceChildren(
      ...this.desk.requirements().services.map((service) => this.serviceCard(service)),
    );
    this.showPublished();
  }

  serviceCard(service) {
    const bring = el("fieldset", "", { className: "bring" }, [
      el("legend", "You bring"),
      ...service.needs.map((need) => PartnerPage.needGroup(need)),
    ]);
    const status = el("p", START, { className: "status" });
    status.setAttribute("role", "status");
    const actions = el("div", "", { className: "actions" }, [el("button", service.name, { type: "submit" })]);
    const form = el("form", "", { className: "card service" }, [
      el("header", "", {}, [
        el("h2", service.name),
        ...(service.exception_notes ? [el("p", service.exception_notes, { className: "note" })] : []),
      ]),
      bring,
      el("div", "", { className: "outcome" }, [
        el("h3", "You receive"),
        el("ul", "", { className: "earned" }, service.issues.map((item) => el("li", item.name))),
        status,
        actions,
      ]),
    ]);
    this.cards.set(service.id, { form, bring, status, actions, submit: actions.firstChild });

    form.addEventListener("change", () => this.showStatus(service.id));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = this.confirm({ service_id: service.id, documents: this.ticked(service.id) });
      if (result.ok) {
        actions.querySelector(".confirmed").focus(); // The pressed button is gone.
        return;
      }
      this.showStatus(service.id, true);
      bring.querySelector("input:not(:checked)").focus();
    });
    return form;
  }

  /** One need: the document we ask for, joined by "or" to each one we accept instead. */
  static needGroup(need) {
    const group = el("div", "", { className: "need" }, [PartnerPage.documentRow(need)]);
    for (const option of need.accepts_instead) {
      const row = PartnerPage.documentRow(option);
      row.classList.add("substitute");
      row.prepend(el("span", "or", { className: "or" }));
      row.querySelector("label").append(el("span", "Accepted instead", { className: "badge" }));
      if (option.exception_notes) {
        row.append(el("details", "", { className: "conditions" }, [el("summary", "Conditions"), el("p", option.exception_notes)]));
      }
      group.append(row);
    }
    return group;
  }

  static documentRow({ document: id, name }) {
    // "Utility bill (proof of address)": the part in brackets is quieter.
    const [, main, extra] = /^(.+?)( \(.+\))$/.exec(name) || [null, name, ""];
    return el("div", "", { className: "doc" }, [
      el("label", "", {}, [
        el("input", "", { type: "checkbox", name: "document", value: id }),
        el("span", main, { className: "name" }, extra ? [el("small", extra)] : []),
      ]),
    ]);
  }

  ticked(serviceId) {
    return new FormData(this.cards.get(serviceId).form).getAll("document");
  }

  /** Say what the ticked documents are enough for. The desk decides, not this page. */
  showStatus(serviceId, asked = false) {
    const { form, status } = this.cards.get(serviceId);
    const documents = this.ticked(serviceId);
    const check = this.desk.check(serviceId, documents);
    form.dataset.state = check.ok ? "ready" : asked ? "refused" : "open";
    if (check.ok) status.textContent = READY;
    else status.textContent = documents.length || asked ? `Still needed: ${check.missing.join("; ")}.` : START;
  }

  /** What the assistant can read: the rules and what was confirmed in this visit. */
  getState() {
    return { ...this.desk.requirements(), page: new URL("./", document.baseURI).href, confirmed_in_this_visit: structuredClone(this.receipts) };
  }

  check(args) {
    return this.desk.check(args.service_id, args.documents);
  }

  /** Confirm a service. The card's button and the assistant both end up here. */
  confirm(args) {
    const result = this.desk.confirm(args.service_id, args.documents, args.completes);
    if (!result.ok) return result;
    this.receipts.push(result);
    this.showReceipt(result);
    return result;
  }

  /** The button turns into the receipt, as it does in the confirmation window. */
  showReceipt(result) {
    const { form, bring, status, actions, submit } = this.cards.get(result.service_id);
    const used = new Set(result.uses.map((use) => use.document));
    for (const input of bring.querySelectorAll("input")) input.checked = used.has(input.value);
    bring.disabled = true;
    form.dataset.state = "confirmed";
    const owed = result.still_owed.map((item) => `${item.name}, within ${item.within_days} days`).join("; ");
    status.textContent = `${owed ? `Done for now. Still owed: ${owed}.` : "Done."} This is a demo, so nothing was stored.`;
    const again = el("button", "Start again", { type: "button", className: "quiet" });
    again.addEventListener("click", () => {
      form.reset();
      bring.disabled = false;
      actions.replaceChildren(submit);
      this.showStatus(result.service_id);
      submit.focus();
    });
    actions.replaceChildren(
      el("p", "", { className: "confirmed", tabIndex: -1 }, [
        el("span", "", { className: "tick" }),
        el("strong", "Confirmed"),
        el("span", result.reference, { className: "reference" }),
      ]),
      again,
    );
  }

  /** The ids other sites use, for the closed "Our published rules" part. */
  showPublished() {
    const { services, documents } = this.desk.file;
    const row = (title, ids) => el("div", "", {}, [el("dt", title), el("dd", "", {}, ids.map((id) => el("code", id)))]);
    document.querySelector("#published").append(
      row("Services", services.map((service) => service.id)),
      row("Documents", Object.keys(documents)),
    );
  }
}
