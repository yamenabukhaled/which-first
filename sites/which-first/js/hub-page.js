// Draws the page and handles its buttons. All decisions come from Planner.
import { el } from "./dom.js";
import { planScene } from "./graph-scene.js";
import { GraphView } from "./graph-view.js";
import { confirmWithPartner, loadRequires } from "./partners.js";

const BREAK_TEXT = { held: "you have it", obtainable: "you can get it", missing: "you don't have it" };

export class HubPage {
  /**
   * @param {Planner} planner
   * @param {object[]} presets PRESETS from site-config.js: {name, documents}.
   */
  constructor(planner, presets) {
    this.planner = planner;
    this.presets = presets;
    this.graph = null;
    this.busy = false;
  }

  start() {
    document.querySelector("#sources").replaceChildren(...this.planner.partners.map((partner) => {
      partner.statusElement = el("span", "Not contacted yet", { className: "source-status" });
      return el("li", "", {}, [
        el("img", "", { src: partner.logo, alt: "", width: 40, height: 40 }),
        el("div", "", {}, [
          el("a", partner.name, { href: `${partner.origin}/`, target: "_blank", rel: "noopener" }),
          el("span", `${new URL(partner.origin).host}/requires.json`, { className: "address" }),
        ]),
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
      HubPage.setSource(partner, "Reading…", "reading");
      try {
        const file = await loadRequires(partner);
        HubPage.setSource(partner, "✓ Rules read", "read");
        return file;
      } catch (error) {
        HubPage.setSource(partner, `Could not be read: ${error.message}`, "failed");
        return null;
      }
    }));
    button.disabled = false;
    // A plan from only some of the offices could be wrong, so show none.
    if (files.includes(null)) {
      button.textContent = "Try again";
      return;
    }
    button.textContent = "Read again";
    document.querySelector("#gate").classList.add("open"); // Shrinks to one line.
    this.planner.useFiles(files);
    document.querySelector("#workspace").hidden = false;
    this.graph ??= new GraphView(document.querySelector("#graph"));
    this.render({ replay: true });
  }

  static setSource(partner, text, state) {
    partner.statusElement.textContent = text;
    partner.statusElement.dataset.state = state;
  }

  render({ replay = false } = {}) {
    const scene = planScene(this.planner);
    this.renderPresets();
    this.renderChecklist();
    this.renderPlan(scene);
    this.renderLoops();
    this.graph.show(scene, { replay });
  }

  renderPresets() {
    document.querySelector("#presets").replaceChildren(...this.presets.map((preset, index) => {
      const button = el("button", preset.name, { type: "button", className: "preset", id: `preset-${index}` });
      button.setAttribute("aria-pressed", String(this.planner.holdsExactly(preset.documents)));
      button.addEventListener("click", () => {
        this.usePreset(preset);
        document.querySelector(`#preset-${index}`).focus(); // The buttons were redrawn.
      });
      return button;
    }));
  }

  /** Replace the ticks with a preset's, and play the picture from the loop onward. */
  usePreset(preset) {
    this.planner.checklist.change(this.planner.changeTo(preset.documents));
    document.querySelector("#step-message").textContent = "";
    this.render({ replay: true });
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
    const count = this.planner.held().length;
    document.querySelector("#tick-count").textContent = `${count} ${count === 1 ? "tick is" : "ticks are"} saved in this browser only: the kind of document, never the document.`;
  }

  renderPlan(scene) {
    const plan = this.planner.plan();
    document.querySelector("#verdict").dataset.mode = scene.mode;
    document.querySelector("#graph-status").textContent = scene.title;
    document.querySelector("#plan-status").textContent = scene.detail;
    document.querySelector("#legend").hidden = scene.mode !== "loop";

    // One card under each node of the line, in the same order. Without a line, only the
    // steps that are still possible.
    const steps = document.querySelector("#steps");
    const doneNodes = scene.mode === "path" ? scene.nodes.filter((node) => node.state === "done") : [];
    steps.replaceChildren(
      ...doneNodes.map((node) => this.doneItem(node.id)),
      ...plan.steps.map((step, index) => this.stepItem(step, index)),
    );
    steps.style.setProperty("--columns", Math.max(1, steps.children.length));
    steps.hidden = !steps.children.length;

    const blocked = document.querySelector("#blocked");
    blocked.hidden = plan.status !== "blocked";
    const names = (ids) => ids.map((id) => this.planner.documentName(id)).join(" + ");
    blocked.replaceChildren(
      el("p", plan.unlocks.length
        ? "Any one of these would unblock you. Do you have it?"
        : "We found no small set of documents that would unblock this. Ask the offices about an exception."),
      el("div", "", { className: "unlocks" }, plan.unlocks.map((set) => {
        const button = el("button", `+ ${names(set)}`, { type: "button", className: "secondary" });
        button.addEventListener("click", () => {
          this.change({ add: set });
          document.querySelector("#verdict").focus(); // This button is gone now.
        });
        return button;
      })),
    );
  }

  /** The card of a service whose documents the visitor already holds. */
  doneItem(key) {
    const service = this.planner.graph.services.get(key);
    const receipt = this.planner.receipts.findLast((item) => item.key === key);
    return el("li", "", { className: "step done" }, [
      el("p", "Done", { className: "step-number" }),
      el("h3", service.name),
      el("p", this.planner.partnerOf(key).name, { className: "step-partner" }),
      el("p", "You have", { className: "step-label" }),
      el("p", service.issues.map((id) => this.planner.documentName(id)).join(", "), { className: "issues" }),
      ...(receipt ? [el("p", `Reference ${receipt.reference}`, { className: "note" })] : []),
    ]);
  }

  stepItem(step, index) {
    const { planner } = this;
    const service = planner.graph.services.get(step.service);
    const partner = planner.partnerOf(step.service);
    const names = (ids) => ids.map((id) => planner.documentName(id)).join(", ");
    const isNext = index === 0;
    const item = el("li", "", { className: isNext ? "step next" : "step" }, [
      el("p", isNext ? "Step 1 — Start here" : `Step ${index + 1}`, { className: "step-number" }),
      el("h3", service.name),
      el("p", partner.name, { className: "step-partner" }),
      el("p", "Hand over", { className: "step-label" }),
      el("ul", "", {}, step.uses.map((use) => {
        const line = el("li", planner.documentName(use.document));
        if (use.substitute) {
          line.append(
            " ",
            el("span", "substitute", { className: "tag" }),
            el("span", `Instead of ${planner.documentName(use.askedFor)}. ${use.note}`, { className: "note" }),
          );
        }
        return line;
      })),
      el("p", `${partner.name} issues`, { className: "step-label" }),
      el("p", names(step.issues), { className: "issues" }),
    ]);
    if (isNext) {
      const button = el("button", `Confirm at ${partner.name}`, { type: "button" });
      button.addEventListener("click", () => this.confirm(step, partner, service));
      item.querySelector(".step-partner").after(button); // High up, so it is in view on a small screen.
      item.append(el("p", `Opens ${new URL(partner.origin).host}. It is told only: ${names(step.uses.map((use) => use.document))}.`, { className: "note" }));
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
      this.planner.receipts.push({ key: step.service, service: service.name, partner: partner.name, reference });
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
