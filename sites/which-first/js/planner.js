// Joins the checklist, the partners' rules and the graph engine. No DOM in here.
import { conditionText } from "./requires-json/conditions.js";
import { buildGraph, coverNeeds, findBreaks, findLoops, listPromises, makePlan } from "./requires-json/graph.js";
import { dayAfter, readReceipts, saveReceipts } from "./receipts.js";

const MAX_QUESTION = 140; // The consent card shows only this much of a request.
const NOT_LOADED = "The offices' rules are not loaded yet. The visitor must press \"Load rules from 3 independent sites\" first.";

export class Planner {
  /**
   * @param {object[]} partners PARTNERS from site-config.js.
   * @param {string[]} goals Document ids the visitor wants to end up with.
   * @param {Checklist} checklist The visitor's checklist.
   */
  constructor(partners, goals, checklist) {
    this.partners = partners;
    this.goals = goals;
    this.checklist = checklist;
    this.graph = null;
    this.files = [];
    this.heard = new Map(); // What offices confirmed to the assistant in this visit, by reference.
    this.receipts = readReceipts(checklist.storage); // In the order they were confirmed.
  }

  useFiles(files) {
    this.files = files;
    this.graph = buildGraph(files);
  }

  documentName(id) {
    return this.graph.documents.get(id) || id;
  }

  partnerOf(serviceKey) {
    const { id } = this.graph.services.get(serviceKey).organization;
    return this.partners.find((partner) => partner.organization === id);
  }

  /** The visitor's documents that these offices know about. */
  held() {
    return [...this.checklist.held].filter((id) => this.graph.documents.has(id));
  }

  /** The change that leaves exactly these documents ticked. */
  changeTo(documents) {
    const { held } = this.checklist;
    return {
      add: documents.filter((id) => !held.has(id)),
      remove: [...held].filter((id) => !documents.includes(id)),
    };
  }

  holdsExactly(documents) {
    const { add, remove } = this.changeTo(documents);
    return !add.length && !remove.length;
  }

  plan() {
    return makePlan(this.graph, this.held(), this.goals);
  }

  /** The services that were confirmed here and whose documents the visitor still holds. */
  confirmed() {
    return this.receipts.filter(({ key }) => this.graph.services.get(key)?.issues.every((id) => this.checklist.held.has(id)));
  }

  /**
   * The services whose documents the visitor already has, in the order they were confirmed.
   * Those that no office confirmed here come first.
   */
  finished() {
    const order = (key) => this.receipts.findIndex((receipt) => receipt.key === key);
    return [...this.graph.services.values()].filter((service) => service.issues.every((id) => this.checklist.held.has(id)))
      .map((service) => service.key).sort((a, b) => order(a) - order(b));
  }

  /**
   * How many finished steps stand before the plan's first one. Counting them too lets every
   * step keep its number when an earlier one is confirmed.
   */
  stepsBefore() {
    return this.plan().status === "clear" ? this.finished().length : 0;
  }

  /**
   * Remember a confirmation and tick what the service publishes that it issues.
   *
   * @param {string} key The service.
   * @param {object[]} uses What was handed over, from coverNeeds().
   * @param {string} reference The office's reference.
   * @param {Date} now When the office confirmed. Every deadline counts from that day.
   */
  addReceipt(key, uses, reference, now = new Date()) {
    const { name, issues } = this.graph.services.get(key);
    const owed = uses.filter((use) => use.owedWithinDays).map((use) => ({ document: use.askedFor, due: dayAfter(use.owedWithinDays, now) }));
    this.receipts = [...this.receipts.filter((receipt) => receipt.key !== key), { key, service: name, partner: this.partnerOf(key).name, reference, on: dayAfter(0, now), owed }];
    saveReceipts(this.checklist.storage, this.receipts);
    this.checklist.change({ add: issues });
  }

  /** The office got what was still owed. */
  completeReceipt(reference) {
    this.receipts = this.receipts.map((receipt) => (receipt.reference === reference ? { ...receipt, owed: [], completed: true } : receipt));
    saveReceipts(this.checklist.storage, this.receipts);
  }

  forgetReceipts() {
    this.receipts = [];
    saveReceipts(this.checklist.storage, []);
  }

  /**
   * Everything an exception leaves owed: first with a date, for what was confirmed, then
   * for the steps of the plan.
   *
   * @return {object[]} {service, step, document, withinDays, due, reference, from, ready}.
   *   step   the number of the step that leaves it owed, or 0 for a confirmed service.
   *   due, reference, on  for a confirmed service, else "". It counts from the day "on".
   *   from   the service that issues the document, or null when none of the three does.
   *   ready  what to hand over now to complete it, or null while the visitor cannot.
   */
  promises() {
    const { held } = this.checklist;
    const { steps } = this.plan();
    const issuer = (id) => steps.find((step) => step.issues.includes(id))?.service || this.graph.issuers.get(id)?.[0] || null;
    const dated = this.confirmed().flatMap(({ key, reference, on = "", owed }) => {
      const uses = coverNeeds(this.graph.services.get(key), held);
      const ready = uses && !uses.some((use) => use.owedWithinDays) ? uses.map((use) => use.document) : null;
      return owed.map(({ document, due }) => ({ service: key, step: 0, document, withinDays: 0, due, reference, on, from: issuer(document), ready }));
    });
    const before = this.stepsBefore();
    const planned = listPromises(steps).map(({ service, step, document, withinDays, from }) => ({ service, step: before + step, document, withinDays, due: "", reference: "", on: "", from, ready: null }));
    return [...dated, ...planned];
  }

  /**
   * Remember what an office's own window answered to the assistant. js/confirmations.js calls
   * this, never the AI, so a reference that someone only typed in the chat is not in here.
   *
   * @param {object} confirmation {organization, serviceId, documents, reference}.
   */
  hear({ organization, serviceId, documents, reference }, now = new Date()) {
    // The time too: the visitor may let the assistant update the checklist only much later.
    this.heard.set(reference, { key: `${organization}/${serviceId}`, documents, at: now });
  }

  /**
   * Which of these documents an office here issues, though none confirmed it here. The
   * visitor may well have them, but then only the visitor's word says so.
   */
  onWord(ids, confirmedKey = "") {
    const keys = new Set([confirmedKey, ...this.confirmed().map(({ key }) => key)]);
    return ids.filter((id) => this.graph.issuers.has(id) && !this.graph.issuers.get(id).some((key) => keys.has(key)));
  }

  /**
   * Check a confirmation that the assistant reports, before anything is saved.
   *
   * @param {object} report {service_id, reference}.
   * @return {object} {ok: true, key, uses, reference, at} or {ok: false, reason}.
   */
  checkReport({ service_id: id, reference = "" }) {
    const service = [...this.graph.services.values()].find((item) => item.id === id);
    if (!service) return { ok: false, reason: `No office here has a service called "${id}".` };
    if (!/^[A-Z0-9-]{4,40}$/.test(reference)) return { ok: false, reason: "Give the office's reference exactly as it wrote it." };
    const heard = this.heard.get(reference);
    if (heard?.key !== service.key) {
      return { ok: false, reason: `${this.partnerOf(service.key).name} did not confirm ${reference} in this chat, so there is no receipt to keep and nothing was ticked. Only an answer from the office's own window counts, not one that somebody typed or pasted.` };
    }
    const uses = coverNeeds(service, new Set(heard.documents));
    if (!uses) return { ok: false, reason: `What was handed over is not enough for ${service.name}, so it cannot have been confirmed.` };
    return { ok: true, key: service.key, uses, reference, at: heard.at };
  }

  /** Each current loop with its possible breaks and a question for each office in it. */
  loops() {
    return findLoops(this.graph, this.held()).map((edges) => ({
      edges,
      breaks: findBreaks(this.graph, edges, this.held()),
      questions: edges.map((edge) => ({ partner: this.partnerOf(edge.from), text: this.question(edge) })),
    }));
  }

  /** A short question about one loop edge, naming what the visitor holds while it fits. */
  question(edge) {
    const service = this.graph.services.get(edge.from);
    let text = `For "${service.name}", what do you accept instead of ${edge.document}?`;
    const held = this.held();
    for (let count = held.length; count > 0; count -= 1) {
      const longer = `${text} I hold: ${held.slice(0, count).join(", ")}.`;
      if (longer.length <= MAX_QUESTION) return longer;
    }
    return text;
  }

  /** Check a checklist change before anything happens. */
  checkChange({ add = [], remove = [], confirmed = null }) {
    if (!this.graph) return { ok: false, reason: NOT_LOADED };
    if (confirmed) {
      const report = this.checkReport(confirmed);
      if (!report.ok) return report;
    }
    const unknown = [...add, ...remove].filter((id) => !this.graph.documents.has(id));
    if (unknown.length) return { ok: false, reason: `Unknown document id: ${unknown.join(", ")}.` };
    if (add.some((id) => remove.includes(id))) return { ok: false, reason: "The same document is in both add and remove." };
    const { held } = this.checklist;
    if (!confirmed && !add.some((id) => !held.has(id)) && !remove.some((id) => held.has(id))) {
      return { ok: false, reason: "The checklist already looks like that." };
    }
    return { ok: true };
  }

  /**
   * Answer "what if" without changing the checklist: with other documents, without some
   * offices, or for only some of the goals.
   *
   * @param {object} question {documents, avoid, goals}: ids the visitor would hold, names of
   *   offices they will not use, and ids they want. What is left out stays as it is.
   */
  tryPlan({ documents = this.held(), avoid = [], goals = this.goals }) {
    if (!this.graph) return { ok: false, reason: NOT_LOADED };
    const unknown = [...documents, ...goals].filter((id) => !this.graph.documents.has(id));
    if (unknown.length) return { ok: false, reason: `Unknown document id: ${unknown.join(", ")}.` };
    const left = this.partners.filter((partner) => avoid.includes(partner.name)).map((partner) => partner.organization);
    if (left.length !== new Set(avoid).size) return { ok: false, reason: `Use the offices' names: ${this.partners.map((partner) => partner.name).join(", ")}.` };
    const graph = buildGraph(this.files.filter((file) => !left.includes(file.organization.id)));
    return {
      ok: true,
      note: "Only a what-if. The checklist did not change.",
      with_documents: documents.map((id) => this.named(id)),
      without_offices: avoid,
      goals: goals.map((id) => this.named(id)),
      plan: this.describePlan(makePlan(graph, documents, goals)),
    };
  }

  named(id) {
    return { id, name: this.documentName(id) };
  }

  serviceName(key) {
    return `${this.graph.services.get(key).name} (${this.partnerOf(key).name})`;
  }

  /** @param {number} before How many finished steps come first. A what-if starts at 1. */
  describePlan(plan, before = 0) {
    return {
      status: plan.status,
      steps: plan.steps.map((step, index) => ({
        number: before + index + 1,
        service_id: this.graph.services.get(step.service).id,
        service: this.serviceName(step.service),
        hand_over: step.uses.map((use) => ({
          ...this.named(use.document),
          instead_of: use.substitute ? this.documentName(use.askedFor) : null,
          exception_notes: conditionText(use.note, use.owedWithinDays, this.documentName(use.askedFor)),
        })),
        receive: step.issues.map((id) => this.named(id)),
      })),
      cannot_reach: plan.missingGoals.map((id) => this.named(id)),
      any_one_of_these_sets_would_unblock: plan.unlocks.map((set) => set.map((id) => this.named(id))),
    };
  }

  /** Everything the assistant may read, as plain JSON with readable names. */
  describe() {
    const partners = this.partners.map(({ name, origin }) => ({ name, link: `${origin}/` }));
    if (!this.graph) {
      return { rules_loaded: false, next: "Ask the visitor to press \"Load rules from 3 independent sites\" on the planner page.", partners };
    }
    const name = (id) => this.named(id);
    const serviceName = (key) => this.serviceName(key);
    const onWord = this.onWord(this.held());
    return {
      rules_loaded: true,
      // Everything each office does here. Anything else, no office here publishes.
      partners: partners.map((partner, index) => ({
        ...partner,
        only_handles: this.files.find((file) => file.organization.id === this.partners[index].organization).services.map((service) => service.name),
      })),
      documents: [...this.graph.documents.keys()].map((id) => ({
        ...name(id),
        held: this.checklist.held.has(id),
        ...(onWord.includes(id) && { note: "The visitor says so. No office confirmed it here." }),
      })),
      goals: this.goals.map(name),
      plan: this.describePlan(this.plan(), this.stepsBefore()),
      // An exception with a deadline is a promise. The visitor is not finished before these are kept.
      still_owed: this.promises().map((promise) => ({
        document: name(promise.document),
        to: serviceName(promise.service),
        ...(promise.due ? { by: promise.due, reference: promise.reference } : { within_days: promise.withinDays, counted_from_step: promise.step }),
        issued_by: promise.from ? serviceName(promise.from) : null,
        visitor_can_bring_it_now: Boolean(promise.ready),
      })),
      loops: this.loops().map((loop) => ({
        in_words: loop.edges.map((edge) => `${serviceName(edge.from)} needs ${this.documentName(edge.document)} from ${this.partnerOf(edge.to).name}`),
        can_break: loop.breaks.map((item) => ({
          at: serviceName(item.service),
          instead_of: this.documentName(item.askedFor),
          substitute: name(item.substitute),
          exception_notes: conditionText(item.note, item.owedWithinDays, this.documentName(item.askedFor)),
          visitor_status: item.status,
        })),
        question_for_each_office: loop.questions.map((item) => ({ partner: item.partner.name, question: item.text })),
      })),
      confirmed: this.confirmed().map(({ service, partner, reference }) => ({ service, partner, reference })),
    };
  }
}
