// Draws the page and handles its buttons. All decisions come from Planner.
import { el } from "./dom.js";
import { confirmWithPartner, loadRequires } from "./partners.js";

const STATUS_TEXT = {
  done: "You already have everything. Nothing left to do.",
  clear: "There is a way through. Follow these steps from top to bottom.",
  blocked: "Still blocked. With what you have now, no office can go first for everything you need.",
};
const BREAK_TEXT = { held: "you have it", obtainable: "you can get it", missing: "you don't have it" };

export class HubPage {
  constructor(planner) {
    this.planner = planner;
    this.busy = false;
  }

  start() {
    document.querySelector("#sources").replaceChildren(...this.planner.partners.map((partner) => {
      partner.statusElement = el("span", "not read yet", { className: "note" });
      return el("li", "", {}, [
        el("a", partner.name, { href: `${partner.origin}/`, target: "_blank", rel: "noopener" }),
        ` (${new URL(partner.origin).host}): `,
        partner.statusElement,
      ]);
    }));
    document.querySelector("#load").addEventListener("click", () => this.load());
  }

  /** Read all three files. The visitor's click on the button is the consent. */
  async load() {
    const button = document.querySelector("#load");
    button.disabled = true;
    const files = await Promise.all(this.planner.partners.map(async (partner) => {
      partner.statusElement.textContent = "reading…";
      try {
        const file = await loadRequires(partner);
        partner.statusElement.textContent = "rules read";
        return file;
      } catch (error) {
        partner.statusElement.textContent = `could not be read: ${error.message}`;
        return null;
      }
    }));
    button.disabled = false;
    // A plan from only some of the offices could be wrong, so show none.
    if (files.includes(null)) {
      button.textContent = "Try again";
      return;
    }
    button.textContent = "Read the rules again";
    this.planner.useFiles(files);
    document.querySelector("#workspace").hidden = false;
    this.render();
  }

  render() {
    this.renderChecklist();
    this.renderPlan();
    this.renderLoops();
  }

  renderChecklist() {
    const { graph, checklist } = this.planner;
    const row = (id) => {
      const input = el("input", "", { type: "checkbox", id: `doc-${id}`, checked: checklist.held.has(id) });
      input.addEventListener("change", () => {
        this.change(input.checked ? { add: [id] } : { remove: [id] });
        document.querySelector(`#doc-${id}`).focus(); // The list was redrawn.
      });
      return el("label", "", { className: "option" }, [input, ` ${this.planner.documentName(id)}`]);
    };
    const ids = [...graph.documents.keys()];
    const group = (title, list) => el("fieldset", "", {}, [el("legend", title), ...list.map(row)]);
    document.querySelector("#checklist").replaceChildren(
      group("Things you bring", ids.filter((id) => !graph.issuers.has(id))),
      group("Things these offices issue", ids.filter((id) => graph.issuers.has(id))),
    );
  }

  renderPlan() {
    const plan = this.planner.plan();
    document.querySelector("#plan-status").textContent = STATUS_TEXT[plan.status];
    document.querySelector("#steps").replaceChildren(...plan.steps.map((step, index) => this.stepItem(step, index === 0)));
    const blocked = document.querySelector("#blocked");
    blocked.hidden = plan.status !== "blocked";
    const names = (ids) => ids.map((id) => this.planner.documentName(id)).join(" and ");
    blocked.replaceChildren(
      el("p", `Out of reach for now: ${plan.missingGoals.map((id) => this.planner.documentName(id)).join(", ")}.`),
      plan.unlocks.length
        ? el("p", "Any one of these would unblock you:")
        : el("p", "We found no small set of documents that would unblock this. Ask the offices about an exception."),
      el("ul", "", {}, plan.unlocks.map((set) => el("li", names(set)))),
    );
  }

  stepItem(step, isNext) {
    const { planner } = this;
    const service = planner.graph.services.get(step.service);
    const partner = planner.partnerOf(step.service);
    const item = el("li", "", {}, [el("strong", `${service.name} at ${partner.name}`)]);
    item.append(el("ul", "", {}, [
      ...step.uses.map((use) => {
        const line = el("li", `Hand over: ${planner.documentName(use.document)}`);
        if (use.substitute) {
          line.append(" ", el("span", "substitute", { className: "tag" }), ` instead of ${planner.documentName(use.askedFor)}. ${use.note}`);
        }
        return line;
      }),
      el("li", `You get: ${step.issues.map((id) => planner.documentName(id)).join(", ")}`),
    ]));
    if (isNext) {
      const button = el("button", `Confirm at ${partner.name}`, { type: "button" });
      button.addEventListener("click", () => this.confirm(step, partner, service));
      item.append(button, el("p", `Opens ${new URL(partner.origin).host} in its own window. It receives only the names of the documents above.`, { className: "note" }));
    }
    return item;
  }

  renderLoops() {
    const { planner } = this;
    const loops = planner.loops();
    const box = document.querySelector("#loops");
    if (!loops.length) {
      box.replaceChildren(el("p", "No loop is left with the documents you have ticked."));
      return;
    }
    box.replaceChildren(...loops.map((loop) => el("div", "", {}, [
      el("ol", "", {}, loop.edges.map((edge) => el("li", `${planner.partnerOf(edge.from).name} wants your ${planner.documentName(edge.document)}, which comes from ${planner.partnerOf(edge.to).name}.`))),
      el("h3", "Where the loop can break"),
      loop.breaks.length
        ? el("ul", "", {}, loop.breaks.map((item) => el("li", `${planner.partnerOf(item.service).name} accepts ${planner.documentName(item.substitute)} instead of ${planner.documentName(item.askedFor)} (${BREAK_TEXT[item.status]}).`)))
        : el("p", "No office publishes a substitute for this loop."),
      el("h3", "Ask an office's assistant about it"),
      el("p", "", {}, loop.questions.flatMap(({ partner, text }) => {
        const button = el("button", `Ask ${partner.name}`, { type: "button", className: "secondary" });
        button.addEventListener("click", () => HubPage.fillChat(`Ask ${partner.name}: ${text}`));
        return [button, " "];
      })),
    ])));
  }

  /** Put a question in the chat box. The visitor reads it and presses Send. */
  static fillChat(text) {
    const input = document.querySelector("#ns-input");
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.scrollIntoView({ block: "center" });
    input.focus();
  }

  /** Change the checklist and redraw. The checkboxes and the assistant both use this. */
  change(change) {
    const check = this.planner.checkChange(change);
    if (!check.ok) return check;
    this.planner.checklist.change(change);
    this.render();
    return { ok: true, ...this.planner.describe() };
  }

  /** Confirm one step in the partner's window, then tick what it issued. */
  async confirm(step, partner, service) {
    if (this.busy) return;
    this.busy = true;
    const message = document.querySelector("#step-message");
    message.textContent = `Waiting for you in ${partner.name}'s window…`;
    try {
      const result = await confirmWithPartner(partner, service.id, step.uses.map((use) => use.document));
      if (result?.ok !== true) {
        message.textContent = String(result?.reason || `${partner.name} did not confirm.`);
        return;
      }
      // Tick only what this service publishes that it issues, whatever the reply says.
      const reference = String(result.reference).slice(0, 40);
      this.planner.receipts.push({ service: service.name, partner: partner.name, reference });
      this.planner.checklist.change({ add: service.issues });
      this.render();
      message.textContent = `${partner.name} confirmed "${service.name}". Reference ${reference}. Your checklist is updated.`;
    } catch (error) {
      message.textContent = `${partner.name} did not finish: ${error.message}`;
    } finally {
      this.busy = false;
    }
  }
}
