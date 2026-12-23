// Draws the page and handles its buttons. All decisions come from Planner.
//
// The presets and the checklist are built once and then only updated, so their changes
// can be animated and the keyboard focus stays where it is.
import { AssistantDrawer } from "./assistant-drawer.js";
import { el } from "./dom.js";
import { planScene, shortName } from "./graph-scene.js";
import { GraphView, MOVE_TIME } from "./graph-view.js";
import { confirmWithPartner, loadRequires } from "./partners.js";

const MESSAGE_TIME = 9000;
const ICONS = {
  paper: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
  arrow: "M3 8h10M9 4l4 4-4 4",
};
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
    const partners = this.planner.partners;
    document.querySelector("#sources").replaceChildren(...partners.map((partner) => {
      partner.statusElement = el("span", "Not contacted yet", { className: "source-status" });
      return el("li", "", { title: `${partner.name} is a separate website at ${partner.origin}` }, [
        el("img", "", { src: partner.logo, alt: "", width: 40, height: 40 }),
        el("div", "", {}, [
          el("a", partner.name, { href: `${partner.origin}/`, target: "_blank", rel: "noopener" }),
          partner.statusElement,
        ]),
      ]);
    }));
    document.querySelector("#read-sources").replaceChildren(...partners.map((partner) => {
      const link = el("a", "", { href: `${partner.origin}/requires.json`, target: "_blank", rel: "noopener" }, [
        el("img", "", { src: partner.logo, alt: partner.name, width: 22, height: 22 }),
      ]);
      link.dataset.tip = `${new URL(partner.origin).host}/requires.json`;
      return el("li", "", {}, [link]);
    }));
    for (const id of ["#load", "#reload"]) document.querySelector(id).addEventListener("click", () => this.load());
    document.querySelector("#reset").addEventListener("click", () => {
      this.planner.receipts = [];
      this.usePreset(this.presets[0]);
    });
    // Pointing at a step card also marks its office in the picture.
    const steps = document.querySelector("#steps");
    steps.addEventListener("pointerover", (event) => this.link(event.target.closest(".step")?.dataset.step));
    steps.addEventListener("pointerleave", () => this.link(null));
  }

  /** Read all three files. The visitor's click on the button is the consent. */
  async load() {
    const buttons = document.querySelectorAll("#load, #reload");
    for (const button of buttons) button.disabled = true;
    const files = await Promise.all(this.planner.partners.map(async (partner) => {
      HubPage.setSource(partner, "Reading…", "reading");
      try {
        const file = await loadRequires(partner);
        HubPage.setSource(partner, "Rules read", "read");
        return file;
      } catch (error) {
        HubPage.setSource(partner, `Could not be read: ${error.message}`, "failed");
        return null;
      }
    }));
    for (const button of buttons) button.disabled = false;
    // A plan from only some of the offices could be wrong, so show none.
    const failed = files.includes(null);
    for (const id of ["#workspace", "#loop-details"]) document.querySelector(id).hidden = failed;
    document.querySelector("#gate").hidden = !failed;
    if (failed) {
      document.querySelector("#load").textContent = "Try again";
      document.querySelector("#load").focus();
      return;
    }
    this.planner.useFiles(files);
    if (!this.graph) {
      this.graph = new GraphView(document.querySelector("#graph"));
      this.graph.onHover = (id) => {
        this.link(id);
        this.renderGlance(id);
      };
    }
    this.buildPresets();
    this.buildChecklist();
    this.render();
    document.querySelector("#verdict").focus({ preventScroll: true }); // The pressed button is gone.
  }

  static setSource(partner, text, state) {
    partner.statusElement.textContent = text;
    partner.statusElement.dataset.state = state;
  }

  render() {
    const scene = planScene(this.planner);
    this.scene = scene;
    this.renderPresets();
    this.renderChecklist();
    this.renderPlan(scene, this.graph.breaksLoop(scene));
    this.renderLoops();
    this.renderGlance(null);
    this.graph.show(scene);
  }

  buildPresets() {
    const thumb = el("span", "", { className: "thumb" });
    document.querySelector("#presets").replaceChildren(thumb, ...this.presets.map((preset) => {
      const button = el("button", preset.name, { type: "button", className: "segment" });
      button.addEventListener("click", () => this.usePreset(preset));
      return button;
    }));
    // The thumb is measured, so measure again when the web font arrives or the page resizes.
    this.thumbObserver ??= new ResizeObserver(() => this.renderPresets());
    this.thumbObserver.disconnect();
    for (const button of document.querySelectorAll(".segment")) this.thumbObserver.observe(button);
  }

  /** Mark the preset that matches the ticks, and slide the thumb under it. */
  renderPresets() {
    const thumb = document.querySelector("#presets .thumb");
    const buttons = [...document.querySelectorAll("#presets .segment")];
    let active = null;
    buttons.forEach((button, index) => {
      const pressed = this.planner.holdsExactly(this.presets[index].documents);
      button.setAttribute("aria-pressed", String(pressed));
      if (pressed) active = button;
    });
    thumb.classList.toggle("shown", Boolean(active));
    if (active) {
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    }
    document.querySelector("#reset").disabled = active === buttons[0] && !this.planner.receipts.length;
  }

  /** Replace the ticks with a preset's. */
  usePreset(preset) {
    this.planner.checklist.change(this.planner.changeTo(preset.documents));
    this.say("");
    this.render();
  }

  buildChecklist() {
    const { graph } = this.planner;
    const chip = (id) => {
      const name = this.planner.documentName(id);
      const input = el("input", "", { type: "checkbox", id: `doc-${id}` });
      input.addEventListener("change", () => this.change(input.checked ? { add: [id] } : { remove: [id] }));
      return el("label", "", { className: "chip", title: name }, [input, el("span", "", { className: "check" }), el("span", shortName(name))]);
    };
    const ids = [...graph.documents.keys()];
    const group = (title, list) => el("fieldset", "", {}, [el("legend", title), el("div", "", { className: "chips" }, list.map(chip))]);
    document.querySelector("#checklist").replaceChildren(
      group("You bring", ids.filter((id) => !graph.issuers.has(id))),
      group("Offices issue", ids.filter((id) => graph.issuers.has(id))),
    );
  }

  renderChecklist() {
    const { graph, checklist } = this.planner;
    for (const id of graph.documents.keys()) document.querySelector(`#doc-${id}`).checked = checklist.held.has(id);
    const count = this.planner.held().length;
    document.querySelector("#tick-count").textContent = `${count} ${count === 1 ? "tick is" : "ticks are"} saved in this browser only: the kind of document, never the document.`;
  }

  /** @param {boolean} afresh The picture plays the loop first, so every card arrives after it. */
  renderPlan(scene, afresh) {
    const plan = this.planner.plan();
    document.querySelector("#verdict").dataset.mode = scene.mode;
    document.querySelector("#graph-status").textContent = scene.title;
    document.querySelector("#plan-status").textContent = scene.detail;
    document.querySelector("#legend").hidden = scene.mode !== "loop";

    // One card under each node of the line, in the same order. Without a line, only the
    // steps that are still possible.
    const steps = document.querySelector("#steps");
    // Where each card is now, even in the middle of a move.
    const places = new Map(afresh ? [] : [...steps.children].map((card) => [card.dataset.step, card.getBoundingClientRect()]));
    const doneNodes = ["path", "done"].includes(scene.mode) ? scene.nodes.filter((node) => node.state === "done") : [];
    steps.replaceChildren(
      ...doneNodes.map((node) => this.doneItem(node.id)),
      ...plan.steps.map((step, index) => this.stepItem(step, index)),
    );
    steps.style.setProperty("--columns", Math.max(1, steps.children.length));
    steps.hidden = !steps.children.length;
    // New cards rise in. The others slide to their new place together with their office above.
    for (const card of steps.children) {
      const from = places.get(card.dataset.step);
      if (from) HubPage.slide(card, from);
      else card.classList.add("arriving");
    }

    const blocked = document.querySelector("#blocked");
    blocked.hidden = plan.status !== "blocked";
    blocked.dataset.mode = scene.mode;
    const names = (ids) => ids.map((id) => this.planner.documentName(id)).join(" + ");
    blocked.replaceChildren(
      el("div", "", {}, [
        el("h3", plan.unlocks.length ? "Any one of these gets you out" : "No way out with these rules"),
        el("p", plan.unlocks.length
          ? "An office accepts it as an exception. Do you have one?"
          : "We found no small set of documents that would unblock this. Ask the offices about an exception."),
      ]),
      el("div", "", { className: "unlocks" }, plan.unlocks.map((set) => {
        const button = el("button", names(set), { type: "button", className: "unlock" });
        button.addEventListener("click", () => {
          this.change({ add: set });
          document.querySelector("#verdict").focus(); // This button is gone now.
        });
        return button;
      })),
    );
  }

  /** Move a card from its old place to where it is now, in step with GraphView's move. */
  static slide(card, from) {
    const to = card.getBoundingClientRect();
    const [x, y] = [from.left - to.left, from.top - to.top];
    if (Math.hypot(x, y) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: MOVE_TIME, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
  }

  /** The top of a step card: number, state, service and office. */
  stepHead(key, number, state) {
    const partner = this.planner.partnerOf(key);
    return [
      el("p", "", { className: "step-top" }, [el("span", number, { className: "step-number" }), ...(state ? [el("span", state, { className: "step-state" })] : [])]),
      el("h3", this.planner.graph.services.get(key).name),
      el("p", "", { className: "step-partner" }, [el("img", "", { src: partner.logo, alt: "", width: 18, height: 18 }), partner.name]),
    ];
  }

  /** The tinted row with the documents a step gives. Its words are read out, not shown. */
  resultRow(words, ids) {
    return el("p", "", { className: "result" }, [
      HubPage.icon("arrow"),
      el("span", "", {}, [
        el("span", `${words}: `, { className: "visually-hidden" }),
        ids.map((id) => shortName(this.planner.documentName(id))).join(" + "),
      ]),
    ]);
  }

  static icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [key, value] of Object.entries({ viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true" })) svg.setAttribute(key, value);
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  /** The card of a service whose documents the visitor already holds. */
  doneItem(key) {
    const service = this.planner.graph.services.get(key);
    const receipt = this.planner.receipts.findLast((item) => item.key === key);
    const item = el("li", "", { className: "step done" }, [
      ...this.stepHead(key, "Done", "✓"),
      this.resultRow("You have", service.issues),
      ...(receipt ? [el("p", "Reference ", { className: "note reference" }, [el("code", receipt.reference)])] : []),
    ]);
    item.dataset.step = key;
    return item;
  }

  stepItem(step, index) {
    const { planner } = this;
    const service = planner.graph.services.get(step.service);
    const partner = planner.partnerOf(step.service);
    const isNext = index === 0;
    // Marked in green: papers that an earlier step gave you. They tie the cards together.
    const earned = new Set(planner.plan().steps.slice(0, index).flatMap((earlier) => earlier.issues));
    const nextWords = this.scene.nodes.some((node) => node.state === "done") ? "Next up" : "Start here";
    const item = el("li", "", { className: isNext ? "step next" : "step" }, [
      ...this.stepHead(step.service, `Step ${index + 1}`, isNext ? nextWords : ""),
      el("div", "", { className: "exchange" }, [
        el("p", "", { className: "brings" }, [
          HubPage.icon("paper"),
          el("span", "", {}, [
            el("span", "Hand over: ", { className: "visually-hidden" }),
            ...step.uses.flatMap((use, at) => [
              at ? " + " : "",
              el("span", shortName(planner.documentName(use.document)), { className: earned.has(use.document) ? "earned" : "" }),
            ]),
          ]),
        ]),
        this.resultRow("You get", step.issues),
        ...step.uses.filter((use) => use.substitute).map((use) => el("p", "", { className: "note" }, [
          el("strong", `${shortName(planner.documentName(use.document))} replaces ${shortName(planner.documentName(use.askedFor))}.`), ` ${use.note}`,
        ])),
      ]),
    ]);
    item.dataset.step = step.service;
    if (isNext) {
      const button = el("button", `Confirm at ${partner.name}`, { type: "button", className: "confirm" });
      button.addEventListener("click", () => this.confirm(step, partner, service));
      item.append(
        button,
        el("p", `Opens ${new URL(partner.origin).host} with only these papers`, { className: "note" }),
      );
    }
    return item;
  }

  /** Mark one service in the picture and in the step cards. Null marks nothing. */
  link(key) {
    if (!this.graph) return;
    this.graph.highlight(key || null);
    for (const card of document.querySelectorAll("#steps .step")) card.classList.toggle("linked", card.dataset.step === key);
  }

  /** The small panel next to the office under the pointer. With step cards below, they say it all. */
  renderGlance(key) {
    const glance = document.querySelector("#glance");
    glance.classList.toggle("shown", Boolean(key) && !["path", "done"].includes(this.scene.mode));
    if (!glance.classList.contains("shown")) return;
    const { planner } = this;
    const service = planner.graph.services.get(key);
    const held = new Set(planner.held());
    const name = (id) => shortName(planner.documentName(id));
    const need = ({ document: id, accepts_instead: options = [] }) => {
      const has = [id, ...options.map((option) => option.document)].some((item) => held.has(item));
      return el("li", name(id), { className: has ? "has" : "lacks" }, options.length ? [el("span", `or ${options.map((option) => name(option.document)).join(", ")}`, { className: "note" })] : []);
    };
    glance.replaceChildren(
      el("strong", service.name),
      el("p", "Needs", { className: "step-label" }),
      el("ul", "", {}, service.needs.map(need)),
      el("p", "Then gives you", { className: "step-label" }),
      el("p", service.issues.map(name).join(", ")),
    );
    // Under an office in the upper half of the picture, above one in the lower half.
    const { x, top, bottom, upper } = this.graph.placeOf(key);
    const stage = document.querySelector("#stage");
    const half = glance.offsetWidth / 2;
    const left = Math.min(stage.clientWidth - half - 12, Math.max(half + 12, x));
    glance.dataset.side = upper ? "below" : "above";
    glance.style.left = `${left - half}px`;
    glance.style.top = `${document.querySelector("#graph").offsetTop + (upper ? bottom + 12 : top - 12 - glance.offsetHeight)}px`;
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
        button.addEventListener("click", () => AssistantDrawer.ask(`Ask ${partner.name}: ${text}`));
        return [button, " "];
      })),
    ])));
  }

  /** Show a short message over the page. It leaves by itself unless something is waiting. */
  say(text, { stay = false } = {}) {
    const message = document.querySelector("#step-message");
    clearTimeout(this.messageTimer);
    message.textContent = text;
    message.classList.toggle("shown", Boolean(text));
    if (text && !stay) this.messageTimer = setTimeout(() => message.classList.remove("shown"), MESSAGE_TIME);
  }

  /** Change the checklist and redraw. The chips and the assistant both use this. */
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
    this.say(`Waiting for you in ${partner.name}'s window…`, { stay: true });
    try {
      const result = await confirmWithPartner(partner, service.id, step.uses.map((use) => use.document));
      if (result?.ok !== true) {
        this.say(String(result?.reason || `${partner.name} did not confirm.`));
        return;
      }
      // Tick only what this service publishes that it issues, whatever the reply says.
      const reference = String(result.reference).slice(0, 40);
      this.planner.receipts.push({ key: step.service, service: service.name, partner: partner.name, reference });
      this.planner.checklist.change({ add: service.issues });
      this.render();
      this.say(`${partner.name} confirmed "${service.name}". Reference ${reference}. Your checklist is updated.`);
    } catch (error) {
      this.say(`${partner.name} did not finish: ${error.message}`);
    } finally {
      this.busy = false;
    }
  }
}
