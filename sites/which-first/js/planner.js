// Joins the checklist, the partners' rules and the graph engine. No DOM in here.
import { buildGraph, findBreaks, findLoops, makePlan } from "./requires-json/graph.js";

const MAX_QUESTION = 140; // The consent card shows only this much of a request.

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
    this.receipts = [];
  }

  useFiles(files) {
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
  checkChange({ add = [], remove = [] }) {
    if (!this.graph) return { ok: false, reason: "The offices' rules are not loaded yet. The visitor must press \"Load rules from 3 independent sites\" first." };
    const unknown = [...add, ...remove].filter((id) => !this.graph.documents.has(id));
    if (unknown.length) return { ok: false, reason: `Unknown document id: ${unknown.join(", ")}.` };
    if (add.some((id) => remove.includes(id))) return { ok: false, reason: "The same document is in both add and remove." };
    const { held } = this.checklist;
    if (!add.some((id) => !held.has(id)) && !remove.some((id) => held.has(id))) {
      return { ok: false, reason: "The checklist already looks like that." };
    }
    return { ok: true };
  }

  /** Everything the assistant may read, as plain JSON with readable names. */
  describe() {
    const partners = this.partners.map(({ name, origin }) => ({ name, link: `${origin}/` }));
    if (!this.graph) {
      return { rules_loaded: false, next: "Ask the visitor to press \"Load rules from 3 independent sites\" on the planner page.", partners };
    }
    const name = (id) => ({ id, name: this.documentName(id) });
    const serviceName = (key) => `${this.graph.services.get(key).name} (${this.partnerOf(key).name})`;
    const plan = this.plan();
    return {
      rules_loaded: true,
      partners,
      documents: [...this.graph.documents.keys()].map((id) => ({ ...name(id), held: this.checklist.held.has(id) })),
      goals: this.goals.map(name),
      plan: {
        status: plan.status,
        steps: plan.steps.map((step, index) => ({
          number: index + 1,
          service_id: this.graph.services.get(step.service).id,
          service: serviceName(step.service),
          hand_over: step.uses.map((use) => ({
            ...name(use.document),
            instead_of: use.substitute ? this.documentName(use.askedFor) : null,
            exception_notes: use.note,
          })),
          receive: step.issues.map(name),
        })),
        cannot_reach: plan.missingGoals.map(name),
        any_one_of_these_sets_would_unblock: plan.unlocks.map((set) => set.map(name)),
      },
      loops: this.loops().map((loop) => ({
        in_words: loop.edges.map((edge) => `${serviceName(edge.from)} needs ${this.documentName(edge.document)} from ${this.partnerOf(edge.to).name}`),
        can_break: loop.breaks.map((item) => ({
          at: serviceName(item.service),
          instead_of: this.documentName(item.askedFor),
          substitute: name(item.substitute),
          exception_notes: item.note,
          visitor_status: item.status,
        })),
        question_for_each_office: loop.questions.map((item) => ({ partner: item.partner.name, question: item.text })),
      })),
      confirmed_in_this_visit: this.receipts.map(({ service, partner, reference }) => ({ service, partner, reference })),
    };
  }
}
