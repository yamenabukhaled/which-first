// The form for one office. It shows and changes the same requires.json as the editor, by
// name, so nobody has to write JSON.
import { el } from "./dom.js";
import { addDocument, addService, readOffice, removeDocument, removeService, renameOffice, renameService, splitNames, writeOffice } from "./office-data.js";

const CLICK_TIME = 60;
const MAX_NOTE = 500; // The longest condition a requires.json may have.

export class OfficeForm {
  /**
   * @param {HTMLElement} box Where the form goes.
   * @param {object} options
   *   others()        the other offices' parsed files.
   *   onChange(text)  called with the new requires.json after every answer.
   *   onRemove()      called before something is removed, so it can come back.
   */
  constructor(box, { others, onChange, onRemove }) {
    this.box = box;
    this.others = others;
    this.onChange = onChange;
    this.onRemove = onRemove;
    this.text = null;
    this.pressed = false;
    addEventListener("pointerdown", () => { this.pressed = true; }, true);
    for (const name of ["pointerup", "pointercancel"]) addEventListener(name, () => { this.pressed = false; }, true);
  }

  /** @return {boolean} Whether the form can show this text. */
  show(text) {
    if (text === this.text) return true; // Its own change came back.
    const data = readOffice(text);
    if (!data) return false;
    this.text = text;
    this.data = data;
    this.draw();
    return true;
  }

  changed() {
    this.text = writeOffice(this.data);
    this.onChange(this.text);
  }

  focus(field = "organization.name") {
    const target = this.box.querySelector(`[data-field="${field}"]`);
    target?.focus();
    return Boolean(target);
  }

  /** Build the form again. The field in use keeps its text and the focus. */
  draw() {
    if (this.pressed) { // Moving things under a pressed pointer would lose the click.
      addEventListener("pointerup", () => setTimeout(() => this.draw(), CLICK_TIME), { once: true });
      return;
    }
    const active = this.box.contains(document.activeElement) ? document.activeElement : null;
    const { services } = this.data;
    this.box.replaceChildren(
      el("datalist", "", { id: "known-documents" }, this.knownNames().map((name) => el("option", "", { value: name }))),
      this.field("Office", "organization.name", "e.g. University Housing", this.data.organization.name || "", (name) => {
        renameOffice(this.data, name, this.others().map((file) => file?.organization?.id));
      }),
      ...services.map((service, index) => this.service(service, index)),
      this.button("+ Another service at this office", "quiet add-service", () => {
        addService(this.data);
        this.changed();
        this.draw();
        this.focus(`services[${services.length - 1}].name`);
      }),
    );
    if (!active?.dataset.field) return;
    const again = this.box.querySelector(`[data-field="${CSS.escape(active.dataset.field)}"]`);
    if (again && active.matches(".adder input")) again.value = active.value;
    again?.focus({ preventScroll: true });
  }

  /** Names to offer while typing: every document of every office. */
  knownNames() {
    const names = [this.data, ...this.others()].flatMap((file) => Object.values(file?.documents || {}));
    return [...new Set(names.filter((name) => typeof name === "string"))].sort();
  }

  field(label, key, placeholder, value, change) {
    const input = el("input", "", { type: "text", value, placeholder, maxLength: 120, autocomplete: "off" });
    input.dataset.field = key;
    input.addEventListener("input", () => {
      change(input.value.trimStart());
      this.changed();
    });
    return el("label", "", { className: "field" }, [el("span", label), input]);
  }

  button(text, className, press, ariaLabel = "") {
    const button = el("button", text, { type: "button", className });
    if (ariaLabel) button.ariaLabel = ariaLabel;
    button.addEventListener("click", press);
    return button;
  }

  service(service, index) {
    const key = `services[${index}]`;
    const several = this.data.services.length > 1;
    return el("section", "", { className: "service", ariaLabel: `Service ${index + 1}` }, [
      el("div", "", { className: "service-top" }, [
        this.field("What people come for", `${key}.name`, "e.g. Get a room", service.name || "", (name) => renameService(this.data, service, name)),
        ...(several ? [this.button("Remove", "quiet", () => {
          this.onRemove();
          removeService(this.data, service);
          this.changed();
          this.draw();
        }, `Remove ${service.name || `service ${index + 1}`}`)] : []),
      ]),
      el("div", "", { className: "flow" }, [
        el("div", "", {}, [
          el("h4", "They must bring"),
          el("ul", "", { className: "inputs" }, (service.needs || []).map((need, at) => this.need(service, need, at, `${key}.needs[${at}]`))),
          this.adder(service, "needs", `${key}.needs`, "e.g. Photo ID", "Add a document they must bring"),
        ]),
        el("span", "→", { ariaHidden: "true" }),
        el("div", "", {}, [
          el("h4", "They leave with"),
          el("ul", "", { className: "outputs" }, (service.issues || []).map((id, at) => el("li", "", {}, [this.name(id), this.cross(service, "issues", at, id)]))),
          this.adder(service, "issues", `${key}.issues`, "e.g. Housing contract", "Add a document they leave with"),
        ]),
      ]),
      ...(service.exception_notes ? [this.condition(service, `${key}.exception_notes`, `Condition for ${service.name || "this service"}`)] : []),
    ]);
  }

  need(service, need, at, key) {
    const or = this.button("+ Accept something else", "quiet or", () => {
      or.replaceWith(this.adder(service, need, `${key}.accepts_instead`, "Also accepted", `What could replace ${this.name(need.document)}`));
      this.focus(`${key}.accepts_instead`);
    }, `Accept something else instead of ${this.name(need.document)}`);
    return el("li", "", {}, [
      this.name(need.document),
      this.cross(service, "needs", at, need.document),
      ...(need.accepts_instead || []).map((option, index) => el("span", `or ${this.name(option.document)}`, {}, [
        this.condition(option, `${key}.accepts_instead[${index}].exception_notes`, `Condition for ${this.name(option.document)}`),
        this.deadline(need, option, `${key}.accepts_instead[${index}].owed_within_days`),
        this.cross(service, need, index, option.document),
      ])),
      or,
    ]);
  }

  /** What the office says about a substitute or a service, in its own words. Empty means no condition. */
  condition(owner, key, label) {
    const input = el("input", "", { type: "text", className: "condition", value: owner.exception_notes || "", placeholder: "Condition, if any", title: owner.exception_notes || "", maxLength: MAX_NOTE, autocomplete: "off", ariaLabel: label });
    input.dataset.field = key;
    input.addEventListener("input", () => {
      const note = input.value.trim();
      if (note) owner.exception_notes = note;
      else delete owner.exception_notes;
      input.title = note;
      this.changed();
    });
    return input;
  }

  /** A substitute may only buy time. Then the document it replaces is owed within some days. */
  deadline(need, option, key) {
    const input = el("input", "", { type: "number", min: 1, max: 3650, step: 1, placeholder: "no", value: option.owed_within_days ?? "", ariaLabel: `Days until ${this.name(need.document)} must still be brought. Leave empty when ${this.name(option.document)} is enough.` });
    input.dataset.field = key;
    input.addEventListener("input", () => {
      if (input.value === "") delete option.owed_within_days;
      else option.owed_within_days = Number(input.value);
      this.changed();
    });
    return el("label", "", { className: "deadline", title: `Is ${this.name(need.document)} still needed later? Leave empty when it is not.` }, ["Original needed later?", input, el("span", "days")]);
  }

  name(id) {
    return typeof this.data.documents[id] === "string" && this.data.documents[id] ? this.data.documents[id] : id;
  }

  cross(service, place, index, id) {
    return this.button("×", "cross", () => {
      this.onRemove();
      removeDocument(this.data, service, place, index);
      this.changed();
      this.draw();
    }, `Remove ${this.name(id)}`);
  }

  /** A field that adds a document on Enter, on Add, or simply when the visitor moves on. */
  adder(service, place, key, placeholder, label) {
    const input = el("input", "", { type: "text", placeholder, maxLength: 120, autocomplete: "off", ariaLabel: label });
    input.dataset.field = key;
    input.setAttribute("list", "known-documents");
    const add = () => {
      const names = splitNames(input.value);
      input.value = "";
      if (!names.length) return;
      for (const name of names) addDocument(this.data, service, place, name, this.others());
      this.changed();
      this.draw();
    };
    // Ready for the next one. A field for a substitute is gone by now, so go to the list it is in.
    const stay = () => this.focus(key) || this.focus(key.replace(/\[\d+\]\.accepts_instead$/, ""));
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      add();
      stay();
    });
    input.addEventListener("blur", add);
    return el("div", "", { className: "adder" }, [input, this.button("Add", "secondary", () => {
      add();
      stay();
    }, label)]);
  }
}
