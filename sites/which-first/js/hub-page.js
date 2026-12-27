// Draws the page and handles its buttons. All decisions come from Planner.
//
// The presets and the checklist are built once and then only updated, so their changes
// can be animated and the keyboard focus stays where it is.
import { AssistantDrawer } from "./assistant-drawer.js";
import { el } from "./dom.js";
import { planScene, shortName } from "./graph-scene.js";
import { GraphView, MOVE_TIME } from "./graph-view.js";
import { confirmWithPartner, loadRequires } from "./partners.js";
import { planText } from "./plan-text.js";
import { StageMascot } from "./page-mascot.js";
import { calendarFile, daysUntil, googleCalendarLink, readableDay } from "./receipts.js";
import { conditionText } from "./requires-json/conditions.js";

const MESSAGE_TIME = 9000;
const LINE = ["path", "owed", "done"]; // The pictures with one step card under each office.
const ICONS = {
  back: "M13 12V8.5a3 3 0 0 0-3-3H3M6 2.5l-3 3 3 3",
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
    this.mascot = new StageMascot(document.querySelector(".on-stage"), document.querySelector("#graph"));
    for (const id of ["#load", "#reload"]) document.querySelector(id).addEventListener("click", () => this.load());
    document.querySelector("#reset").addEventListener("click", () => {
      this.planner.forgetReceipts();
      this.usePreset(this.presets[0]);
      document.querySelector("#presets .segment").focus(); // Reset is gone until there is something to reset.
    });
    document.querySelector("#edit-documents").addEventListener("click", () => this.editDocuments(!document.querySelector(".dock").classList.contains("open")));
    const copy = document.querySelector("#copy-plan");
    copy.addEventListener("click", async () => {
      const copied = await navigator.clipboard.writeText(planText(this.planner)).then(() => true, () => false);
      this.say(copied ? "The plan is copied. Paste it into a message or a note." : "Your browser did not allow copying.");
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
    // The privacy points help people decide to press the button. After that they are clutter.
    for (const id of ["#gate", "#privacy"]) document.querySelector(id).hidden = !failed;
    document.querySelector("#reload").hidden = failed;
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
      // In a narrow window the row scrolls sideways, so keep the pressed one in sight.
      const row = active.parentElement;
      if (active !== this.activePreset && row.scrollWidth > row.clientWidth) row.scrollTo({ left: active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2, behavior: "smooth" });
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.height = `${active.offsetHeight}px`; // On a phone there are two rows.
      thumb.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
    }
    this.activePreset = active;
    document.querySelector("#reset").hidden = active === buttons[0] && !this.planner.receipts.length;
  }

  /** Replace the ticks with a preset's. */
  usePreset(preset) {
    this.planner.checklist.change(this.planner.changeTo(preset.documents));
    this.editDocuments(false);
    this.say("");
    this.render();
  }

  buildChecklist() {
    const { graph } = this.planner;
    const chip = (id) => {
      const name = this.planner.documentName(id);
      const input = el("input", "", { type: "checkbox", id: `doc-${id}` });
      input.addEventListener("change", () => {
        this.editDocuments(true); // An unticked one would vanish from the short list.
        this.change(input.checked ? { add: [id] } : { remove: [id] });
      });
      return el("label", "", { className: "chip", title: name }, [input, el("span", "", { className: "check" }), el("span", shortName(name))]);
    };
    const ids = [...graph.documents.keys()];
    const group = (title, list) => el("fieldset", "", {}, [el("legend", title), el("div", "", { className: "chips" }, list.map(chip))]);
    document.querySelector("#checklist").replaceChildren(
      group("You bring", ids.filter((id) => !graph.issuers.has(id))),
      group("Offices issue", ids.filter((id) => graph.issuers.has(id))),
    );
  }

  /** Show every document to tick, or only the ones the visitor has. */
  editDocuments(open) {
    document.querySelector(".dock").classList.toggle("open", open);
    const button = document.querySelector("#edit-documents");
    button.setAttribute("aria-expanded", String(open));
    button.textContent = open ? "Close" : "Add or remove";
  }

  renderChecklist() {
    const { graph, checklist } = this.planner;
    for (const id of graph.documents.keys()) document.querySelector(`#doc-${id}`).checked = checklist.held.has(id);
  }

  /** @param {boolean} afresh The picture plays the loop first, so every card arrives after it. */
  renderPlan(scene, afresh) {
    const plan = this.planner.plan();
    document.querySelector("#verdict").dataset.mode = scene.mode;
    document.querySelector("#graph-status").textContent = scene.title;
    document.querySelector("#plan-status").textContent = scene.detail;
    document.querySelector("#copy-plan").hidden = !["path", "owed"].includes(scene.mode);

    // One card under each node of the line, in the same order. Without a line, only the
    // steps that are still possible.
    const steps = document.querySelector("#steps");
    // Where each card is now, even in the middle of a move.
    const places = new Map(afresh ? [] : [...steps.children].map((card) => [card.dataset.step, card.getBoundingClientRect()]));
    const doneNodes = LINE.includes(scene.mode) ? scene.nodes.filter((node) => node.state === "done") : [];
    const before = this.planner.stepsBefore();
    steps.replaceChildren(
      ...doneNodes.map((node) => this.doneItem(node.id)),
      ...plan.steps.map((step, index) => this.stepItem(step, before + index + 1, index === 0)),
    );
    this.renderPromises(steps);
    steps.style.setProperty("--columns", Math.max(1, steps.children.length));
    steps.hidden = !steps.children.length;
    steps.classList.toggle("under-line", LINE.includes(scene.mode)); // The picture names each card's office.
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
    // What every way out needs is said once, in the question.
    const common = plan.unlocks.length > 1 ? plan.unlocks[0].filter((id) => plan.unlocks.every((set) => set.length > 1 && set.includes(id))) : [];
    blocked.replaceChildren(
      el("div", "", {}, [
        el("h3", plan.unlocks.length ? `Do you have ${common.length ? `your ${names(common)} and ` : ""}one of these?` : "No way out with these rules"),
        el("p", plan.unlocks.length
          ? "One is enough. An office accepts it as an exception."
          : "We found no small set of documents that would unblock this. Ask the offices about an exception."),
      ]),
      el("div", "", { className: "unlocks" }, plan.unlocks.map((set) => {
        const button = el("button", names(set.filter((id) => !common.includes(id))), { type: "button", className: "unlock" });
        button.addEventListener("click", () => {
          this.change({ add: set });
          document.querySelector("#verdict").focus(); // This button is gone now.
        });
        return button;
      })),
    );
  }

  /**
   * Show what is still owed on the card of the office that issues it, because that is the
   * moment to bring it. Without such a card, on the card of the office that waits for it.
   */
  renderPromises(steps) {
    const cardOf = (key) => key && steps.querySelector(`[data-step="${key}"]`);
    for (const promise of this.planner.promises()) {
      const card = cardOf(promise.from) || cardOf(promise.service);
      // Above the button, so that the buttons of all cards stand in one line.
      card?.insertBefore(this.promiseBox(promise, card === cardOf(promise.from)), card.querySelector(".confirm, .step-confirmed"));
    }
  }

  /** @param {boolean} hasPaper The card already names the document, as what you get there. */
  promiseBox({ service: key, step, document: id, withinDays, due, reference, on, ready }, hasPaper) {
    const partner = this.planner.partnerOf(key);
    const paper = shortName(this.planner.documentName(id));
    const left = due ? daysUntil(due) : 0;
    const when = !due ? `within ${withinDays} days of step ${step}`
      : left < 0 ? `It was due on ${readableDay(due)}` : `by ${readableDay(due)}`;
    const words = due && left < 0 ? `${partner.name} still needs the ${paper}. ${when}.` : `Then bring ${hasPaper ? "it" : `the ${paper}`} to ${partner.name} ${when}.`;
    const box = el("div", "", { className: "owed-note" }, [
      el("p", "", {}, [HubPage.icon("back"), el("span", words)]),
    ]);
    box.classList.toggle("late", left < 0);
    if (!due) return box;
    const [calendar, menu] = HubPage.calendarMenu({
      id: `${reference}-${id}`,
      due,
      title: `Bring the ${paper} to ${partner.name}`,
      details: `Still owed for ${reference}. ${partner.origin}/\nA demo: the office and its rules are made up.`,
    }, on && `${daysUntil(due, new Date(`${on}T00:00`))} days from ${readableDay(on)}, when ${partner.name} confirmed.`);
    box.querySelector("p > span").append(" ", calendar);
    box.append(menu);
    if (ready) {
      const bring = el("button", `Bring it to ${partner.name}`, { type: "button", className: "bring" });
      bring.addEventListener("click", () => this.keepPromise({ key, partner, paper, reference, ready }));
      box.append(bring);
    }
    return box;
  }

  /**
   * The button that offers a deadline to the visitor's own calendar, and its menu.
   *
   * @param {object} event {id, due, title, details}, for receipts.js.
   * @param {string} counted How the day was counted, in words, or "".
   */
  static calendarMenu(event, counted) {
    const name = `calendar-${event.id}`;
    const google = el("a", "", { href: googleCalendarLink(event), target: "_blank", rel: "noopener noreferrer" }, [
      el("strong", "Google Calendar"), el("small", "Opens with the date filled in"),
    ]);
    const file = el("button", "", { type: "button" }, [
      el("strong", "Outlook, Apple or another app"), el("small", "Downloads a file to open"),
    ]);
    file.addEventListener("click", () => HubPage.download(`${event.id}.ics`, calendarFile(event)));
    const menu = el("div", "", { id: name, className: "menu calendar-menu", popover: "auto" }, [
      el("p", "", {}, [el("strong", readableDay(event.due)), el("small", counted)]), google, file,
    ]);
    for (const choice of [google, file]) choice.addEventListener("click", () => menu.hidePopover());
    const button = el("button", "Add to calendar", { type: "button", className: "calendar", popoverTargetElement: menu });
    // The menu opens next to its own button.
    button.style.setProperty("anchor-name", `--${name}`);
    menu.style.setProperty("position-anchor", `--${name}`);
    return [button, menu];
  }

  static download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    el("a", "", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Move a card from its old place to where it is now, in step with GraphView's move. */
  static slide(card, from) {
    const to = card.getBoundingClientRect();
    const [x, y] = [from.left - to.left, from.top - to.top];
    if (Math.hypot(x, y) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: MOVE_TIME, easing: "cubic-bezier(0.65, 0, 0.35, 1)" });
  }

  /** The top of a step card: its number, the service and the office. */
  stepHead(key, number) {
    const partner = this.planner.partnerOf(key);
    return [
      el("h3", "", {}, [el("span", number, { className: "step-number" }), this.planner.graph.services.get(key).name]),
      el("p", "", { className: "step-partner" }, [el("img", "", { src: partner.logo, alt: "", width: 18, height: 18 }), partner.name]),
    ];
  }

  /** What goes in and what comes out: rows of a word and its documents, one on each line. */
  exchange(rows) {
    return el("dl", "", { className: "exchange" }, Object.entries(rows).flatMap(([word, ids]) => [
      el("dt", word),
      el("dd", "", { className: word === "Bring" ? "" : "result" }, ids.map((id) => el("span", shortName(this.planner.documentName(id))))),
    ]));
  }

  /** The small print of a substitute. The headline already says that it is accepted. */
  smallPrint({ document: id, askedFor, owedWithinDays, note }) {
    const name = (item) => shortName(this.planner.documentName(item));
    return el("details", "", { className: "small-print" }, [
      el("summary", `About the ${name(id)}`),
      el("p", `${note} It replaces the ${name(askedFor)}${owedWithinDays ? ` for ${owedWithinDays} days` : ""}.`.trim()),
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
    const receipt = this.planner.confirmed().find((item) => item.key === key);
    const item = el("li", "", { className: "step done" }, [
      ...this.stepHead(key, "✓"),
      this.exchange({ "You have": service.issues }),
      ...(receipt ? [
        el("p", "✓ Confirmed", { className: "step-confirmed" }),
        el("p", `Reference ${receipt.reference}`, { className: "note" }),
      ] : []),
    ]);
    item.dataset.step = key;
    return item;
  }

  stepItem(step, number, isNext) {
    const { planner } = this;
    const service = planner.graph.services.get(step.service);
    const partner = planner.partnerOf(step.service);
    const item = el("li", "", { className: isNext ? "step next" : "step" }, [
      ...this.stepHead(step.service, String(number)),
      this.exchange({ Bring: step.uses.map((use) => use.document), Get: step.issues }),
      ...step.uses.filter((use) => use.substitute).map((use) => this.smallPrint(use)),
    ]);
    item.dataset.step = step.service;
    // Every step has its button from the start. Only the next one can be pressed.
    const button = el("button", `Confirm at ${partner.name}`, { type: "button", className: "confirm", disabled: !isNext });
    button.addEventListener("click", () => this.confirm(step, partner, service));
    item.append(button, isNext
      ? el("p", "Shares only these documents", { className: "note", title: new URL(partner.origin).host })
      : el("p", `Finish step ${number - 1} first`, { className: "note" }));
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
    glance.classList.toggle("shown", Boolean(key) && !LINE.includes(this.scene.mode));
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
    document.querySelector("#loop-details").hidden = !loops.length;
    box.replaceChildren(...loops.map((loop) => el("div", "", {}, [
      el("ol", "", {}, loop.edges.map((edge) => el("li", `${planner.partnerOf(edge.from).name} wants your ${planner.documentName(edge.document)}, which comes from ${planner.partnerOf(edge.to).name}.`))),
      el("h3", "Where the loop can break"),
      loop.breaks.length
        ? el("ul", "", {}, loop.breaks.map((item) => el("li", `${planner.partnerOf(item.service).name} accepts ${planner.documentName(item.substitute)} instead of ${planner.documentName(item.askedFor)} (${BREAK_TEXT[item.status]}). ${conditionText("", item.owedWithinDays, planner.documentName(item.askedFor))}`)))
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
    if (change.confirmed) {
      const { key, uses, reference, at } = this.planner.checkReport(change.confirmed);
      this.planner.addReceipt(key, uses, reference, at);
    }
    this.planner.checklist.change(change);
    this.render();
    return { ok: true, ...this.planner.describe() };
  }

  /** Confirm one step in the partner's window, then tick what it issued. */
  async confirm(step, partner, service) {
    const result = await this.askPartner(partner, service.id, step.uses.map((use) => use.document));
    if (!result) return;
    // Tick only what this service publishes that it issues, whatever the reply says.
    this.planner.addReceipt(step.service, step.uses, result.reference);
    this.render();
    this.say(`${partner.name} confirmed "${service.name}". Reference ${result.reference}. Your checklist is updated.`);
    this.mascot.play("happy");
  }

  /** Bring a document that was still owed. The office's window decides, as for any step. */
  async keepPromise({ key, partner, paper, reference, ready }) {
    const result = await this.askPartner(partner, this.planner.graph.services.get(key).id, ready, reference);
    if (!result) return;
    this.planner.completeReceipt(reference);
    this.render();
    this.say(`${partner.name} has your ${paper}. Nothing is owed for ${reference} any more.`); // The mascot sees by itself when all is done.
    document.querySelector("#verdict").focus({ preventScroll: true }); // The pressed button is gone.
  }

  /**
   * Open the partner's window and wait for the answer. Says why when there is none.
   *
   * @return {Promise<object|null>} {reference} once the partner confirmed.
   */
  async askPartner(partner, serviceId, documents, completes = "") {
    if (this.busy) {
      this.say("Another office's window is still open. Answer or close that one first.", { stay: true });
      return null;
    }
    this.busy = true;
    this.say(`Waiting for you in ${partner.name}'s window…`, { stay: true });
    try {
      const result = await confirmWithPartner(partner, serviceId, documents, completes);
      if (result?.ok !== true) {
        this.say(String(result?.reason || `${partner.name} did not confirm.`));
        return null;
      }
      return { reference: String(result.reference).slice(0, 40) };
    } catch (error) {
      this.say(/bridge closed/i.test(error.message)
        ? `${partner.name}'s window closed without an answer, so nothing changed here.`
        : `${partner.name} did not finish: ${error.message}`);
      return null;
    } finally {
      this.busy = false;
    }
  }
}
