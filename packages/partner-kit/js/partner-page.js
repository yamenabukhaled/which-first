// The partner site's page: one form per service, and the receipts of this visit.
import { el } from "./dom.js";

export class PartnerPage {
  constructor(desk) {
    this.desk = desk;
    this.receipts = [];
    this.messages = new Map();
  }

  render() {
    document.querySelector("#services").replaceChildren(
      ...this.desk.requirements().services.map((service) => this.serviceForm(service)),
    );
  }

  serviceForm(service) {
    const form = el("form", "", { className: "card" }, [el("h2", service.name)]);
    if (service.exception_notes) form.append(el("p", service.exception_notes, { className: "note" }));
    for (const need of service.needs) form.append(this.needField(service, need));
    form.append(el("p", `You get: ${service.issues.map((item) => item.name).join(", ")}.`));
    const message = el("p", "", { className: "error", hidden: true });
    message.setAttribute("role", "alert");
    this.messages.set(service.id, message);
    form.append(message, el("button", service.name, { type: "submit" }));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const documents = [...new FormData(form).values()].filter(Boolean);
      const result = this.confirm({ service_id: service.id, documents });
      if (!result.ok) {
        message.textContent = result.reason;
        message.hidden = false;
      }
    });
    return form;
  }

  needField(service, need) {
    const field = el("fieldset", "", {}, [el("legend", need.name)]);
    const add = (value, text, note = "", checked = false) => {
      const input = el("input", "", { type: "radio", name: need.document, value, defaultChecked: checked });
      const label = el("label", "", { className: "option" }, [input, ` ${text}`]);
      if (note) label.append(el("span", ` ${note}`, { className: "note" }));
      field.append(label);
    };
    add(need.document, `I have it: ${need.name}`);
    for (const option of need.accepts_instead) add(option.document, `Instead: ${option.name}.`, option.exception_notes);
    add("", "I don't have this yet", "", true);
    return field;
  }

  /** What the assistant can read: the rules and what was confirmed in this visit. */
  getState() {
    return { ...this.desk.requirements(), page: new URL("./", document.baseURI).href, confirmed_in_this_visit: structuredClone(this.receipts) };
  }

  check(args) {
    return this.desk.check(args.service_id, args.documents);
  }

  /** Confirm a service. The form's button and the assistant both end up here. */
  confirm(args) {
    const result = this.desk.confirm(args.service_id, args.documents);
    if (!result.ok) return result;
    this.messages.get(args.service_id).hidden = true;
    this.receipts.push(result);
    document.querySelector("#receipts").replaceChildren(...this.receipts.map((receipt) => el(
      "li",
      `${receipt.service}: reference ${receipt.reference}. Issued: ${receipt.issues.map((item) => item.name).join(", ")}.`,
    )));
    return result;
  }
}
