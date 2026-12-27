// The loop-finder for other websites: rules in, plain facts out. Pure: it reads only what the
// caller sent. It knows nothing about our page, our visitor or our demo offices, and it never
// opens an address. bridge/bridge-actions.js shares it with every site.
//
// All the work is done by the planner's and the validator's own code. This file checks the
// input, asks that code, and writes the answer with readable names next to the ids.
import { findFixes } from "./loop-fixes.js";
import { loopInWords, planOffice } from "./office-assistant.js";
import { findLookalikes, splitText } from "./office-files.js";
import { checkText } from "./requires-json/check-text.js";
import { conditionText } from "./requires-json/conditions.js";
import { findBreaks, findLoops, listOutsideDocuments, listPromises, makePlan, MAX_LOOPS } from "./requires-json/graph.js";
import { validateRequires } from "./requires-json/validate.js";

// Far above real paperwork. The worst input I could build within these takes 0.4 seconds on a
// laptop, most of it in findUnlocks(). It triples with 60 services, so measure before raising them.
// "rules" counts every document that is asked for, accepted instead or given.
export const LIMITS = { offices: 20, services: 40, documents: 100, rules: 300 };
const DESCRIBED_LOOPS = 5; // In one answer. The rest are only counted, up to the engine's MAX_LOOPS.
const MAX_SUBSTITUTES = 6; // Substitutes tried for each loop. Each try checks every file again.
const MAX_ANSWER = 60000; // The runtime refuses an answer of more than 64 KB.

const plain = (text) => text.trim().toLowerCase();
const refuse = (reason) => ({ ok: false, reason });
const short = (text, length = 200) => (text.length > length ? `${text.slice(0, length)}…` : text);
class BadInput extends Error {}

/**
 * Find the loops between some offices, what could open each one, and an order.
 *
 * @param {object} question What another site sent.
 *   services  [{office, name, needs, gives, condition}], as in office-schema.js.
 *   files     requires.json files, each as JSON text. Both kinds can be mixed.
 *   held      names or ids of the documents the visitor has. Left out: see "assumes".
 *   goals     names or ids of the documents the visitor wants. Left out: everything.
 * @return {object} {ok: true, summary, loops, plan, ...} or {ok: false, reason}.
 */
export function answerLoops({ services = [], files = [], held = null, goals = null } = {}) {
  try {
    const offices = addServices(readFiles(files), services);
    if (!offices.length) return refuse("Nothing to check. Send services, or files with the text of each requires.json.");
    checkSize(offices);
    const { problem, graph, loops } = checkText(JSON.stringify(offices));
    if (problem) return refuse(short(problem));
    return new Answer(offices, graph, loops.length).write(held, goals);
  } catch (error) {
    if (error instanceof BadInput) return refuse(error.message);
    throw error;
  }
}

/** Read each text, which holds one file or a list of them. */
function readFiles(texts) {
  if (texts.length > LIMITS.offices) throw new BadInput(tooMany("offices", texts.length));
  const offices = texts.flatMap((text, index) => {
    if (/^\s*https?:\/\//i.test(text)) throw new BadInput(`files[${index}] is an address. This tool never opens one. Send the text of the file instead.`);
    return splitText(text).map((one) => {
      try {
        return JSON.parse(one);
      } catch (error) {
        throw new BadInput(`files[${index}] is not valid JSON. ${short(error.message)}`);
      }
    });
  });
  if (offices.length > LIMITS.offices) throw new BadInput(tooMany("offices", offices.length));
  offices.forEach((office, index) => {
    const errors = validateRequires(office);
    if (!errors.length) return;
    const name = typeof office?.organization?.name === "string" ? ` (${short(office.organization.name, 80)})` : "";
    const more = errors.length > 5 ? ` And ${errors.length - 5} more.` : "";
    throw new BadInput(`Office ${index + 1} in files${name} is not a valid requires.json. ${errors.slice(0, 5).map((error) => short(error)).join(" ")}${more}`);
  });
  checkSize(offices);
  return offices;
}

/** Turn described services into requires.json files. A name used before keeps its id, so offices connect. */
function addServices(offices, services) {
  checkCount("services", services.length);
  checkCount("rules", services.reduce((sum, { needs, gives }) => sum + gives.length + needs.reduce((all, need) => all + 1 + (need.accepts_instead?.length || 0), 0), 0));
  const groups = new Map();
  for (const { office, ...service } of services) {
    if (!groups.has(plain(office))) groups.set(plain(office), { office, services: [] });
    groups.get(plain(office)).services.push(service);
  }
  const texts = offices.map((office) => JSON.stringify(office));
  for (const group of groups.values()) {
    if (offices.some((office) => plain(office.organization.name) === plain(group.office))) throw new BadInput(`${group.office} is in both files and services. Send each office once.`);
    const made = planOffice(texts, group);
    if (!made.ok) throw new BadInput(made.reason);
    texts.push(made.text);
  }
  return texts.map((text) => JSON.parse(text));
}

const tooMany = (what, count) => `Too much at once: ${count} ${what}, and the limit is ${LIMITS[what]}. Send only the offices that ask for each other's documents.`;
function checkCount(what, count) {
  if (count > LIMITS[what]) throw new BadInput(tooMany(what, count));
}

function checkSize(offices) {
  const services = offices.flatMap((office) => office.services);
  checkCount("offices", offices.length);
  checkCount("services", services.length);
  checkCount("documents", new Set(offices.flatMap((office) => Object.keys(office.documents))).size);
  checkCount("rules", services.reduce((sum, { needs, issues }) => sum + issues.length + needs.reduce((all, need) => all + 1 + (need.accepts_instead?.length || 0), 0), 0));
}

/** Writes the engine's results by name. */
class Answer {
  constructor(offices, graph, ruleLoops) {
    this.offices = offices;
    this.graph = graph;
    this.ruleLoops = ruleLoops; // Loops for someone who holds nothing yet. A fix is judged by these.
    this.outside = listOutsideDocuments(graph);
  }

  write(held, goals) {
    const { graph } = this;
    const has = held && this.idsOf(held);
    const wants = goals ? this.idsOf(goals) : { ids: [...graph.issuers.keys()], unknown: [] };
    if (wants.unknown.length) return refuse(`No office here mentions ${wants.unknown.map((name) => short(name, 80)).join(", ")}, so there is no way to plan for it. Use a name or id from the rules you sent.`);
    // With no visitor to ask about, take one who has what these offices ask for first and none of them gives.
    const start = has ? has.ids : this.outside.filter((id) => [...graph.services.values()].some((service) => service.needs.some((need) => need.document === id)));
    const loops = findLoops(graph, start);
    const answer = {
      ok: true,
      summary: "",
      loop_count: loops.length,
      loops: loops.slice(0, DESCRIBED_LOOPS).map((edges) => this.loop(edges, start, Boolean(has))),
      plan: {
        ...(has ? { for_someone_with: has.ids.map((id) => this.named(id)) } : { assumes_people_already_have: start.map((id) => this.named(id)) }),
        ...this.plan(makePlan(graph, start, wants.ids)),
      },
      // Offices connect only by a document's name or id, so these can hide a loop.
      documents_no_office_here_gives: this.outside.map((id) => ({
        ...this.named(id),
        used_by: this.offices.filter((office) => office.documents[id]).map((office) => office.organization.name),
      })),
      maybe_the_same_document: findLookalikes(this.offices, graph).map((pair) => ({ no_office_gives: this.named(pair.from), but_an_office_gives: this.named(pair.to) })),
      ...(has?.unknown.length && { held_but_no_office_mentions: has.unknown.map((name) => short(name, 80)) }),
    };
    // Long names in long loops can pass the runtime's limit. The counts stay right.
    while (JSON.stringify(answer).length > MAX_ANSWER && answer.loops.length) answer.loops.pop();
    answer.summary = this.summary(answer);
    if (JSON.stringify(answer).length > MAX_ANSWER) return refuse("The answer would be over 64 KB. Send fewer offices or shorter names.");
    return answer;
  }

  /** The ids behind names or ids. Two offices may call one document by different names. */
  idsOf(wanted) {
    const ids = new Set();
    const unknown = wanted.filter((name) => {
      const found = this.offices.flatMap(({ documents }) => Object.keys(documents).filter((id) => id === name.trim() || plain(documents[id]) === plain(name)));
      found.forEach((id) => ids.add(id));
      return !found.length;
    });
    return { ids: [...ids], unknown };
  }

  named(id) {
    return { id, name: this.graph.documents.get(id) || id };
  }

  place(key) {
    const { organization, name } = this.graph.services.get(key);
    return { office: organization.name, service: name };
  }

  loop(edges, start, forVisitor) {
    const breaks = findBreaks(this.graph, edges, start);
    // Asked first, does a substitute really leave fewer loops? It may lead into another one. Where
    // the engine stopped counting, fewer cannot be seen, so nothing is claimed.
    const tried = breaks.slice(0, this.ruleLoops < MAX_LOOPS ? MAX_SUBSTITUTES : 0).map((item) => {
      const opens = findFixes(this.offices, { breaks: [item] }, this.ruleLoops).length > 0;
      const owed = this.named(item.askedFor).name;
      return {
        opens,
        ...this.place(item.service),
        accepts: this.named(item.substitute),
        instead_of: this.named(item.askedFor),
        ...((item.note || item.owedWithinDays) && { condition: conditionText(item.note, item.owedWithinDays, owed) }),
        ...(item.owedWithinDays && { must_still_bring: { ...this.named(item.askedFor), owed_within_days: item.owedWithinDays } }),
        given_by: (this.graph.issuers.get(item.substitute) || []).map((key) => this.place(key).office),
        ...(forVisitor && { visitor: { held: "has it", obtainable: "can get it from these offices", missing: "does not have it" }[item.status] }),
      };
    });
    const list = (wanted) => tried.filter(({ opens }) => opens === wanted).map(({ opens, ...rest }) => rest);
    return {
      in_words: loopInWords(this.graph, edges),
      steps: edges.map((edge) => ({ ...this.place(edge.from), asks_for: this.named(edge.document), from: this.place(edge.to) })),
      ways_out: list(true),
      ...(list(false).length && { accepted_but_leads_into_a_loop: list(false) }),
      ...(breaks.length > tried.length && { substitutes_not_tried: breaks.length - tried.length }),
    };
  }

  plan(plan) {
    const list = (ids) => ids.map((id) => this.named(id));
    const promises = listPromises(plan.steps);
    return {
      status: plan.status, // "clear", "blocked", or "done" when the visitor already has everything.
      steps: plan.steps.map((step, index) => ({
        number: index + 1,
        ...this.place(step.service),
        bring: step.uses.map((use) => ({
          ...this.named(use.document),
          ...(use.substitute && { instead_of: this.named(use.askedFor).name, condition: conditionText(use.note, use.owedWithinDays, this.named(use.askedFor).name) }),
        })),
        get: list(step.issues),
      })),
      ...(promises.length && { still_owed_afterwards: promises.map((promise) => ({ ...this.named(promise.document), to: this.place(promise.service).office, within_days: promise.withinDays, counted_from_step: promise.step })) }),
      ...(plan.status === "blocked" && {
        cannot_reach: list(plan.missingGoals),
        // The smallest sets of documents from elsewhere. Having any one whole set is enough.
        any_one_of_these_sets_would_unblock: plan.unlocks.slice(0, 20).map(list),
      }),
    };
  }

  /** The answer in a few plain sentences, ready to show to a visitor. */
  summary({ loop_count: count, loops, plan, documents_no_office_here_gives: outside }) {
    const offices = this.offices.length === 1 ? "the services of this office" : `these ${this.offices.length} offices`;
    const parts = [`${count ? `${count < MAX_LOOPS ? "" : "At least "}${count} loop${count === 1 ? "" : "s"}` : "No loop found"} between ${offices}.`];
    if (count > loops.length) parts.push(`This answer describes ${loops.length} of them.`);
    const ways = loops.map((loop) => loop.ways_out);
    if (count === 1 && loops.length) {
      parts.push(ways[0].length
        ? `It can open at ${inWords(ways[0].map((way) => `${short(way.office, 80)}, which accepts ${short(way.accepts.name, 80)} instead of ${short(way.instead_of.name, 80)}`), "or at")}.`
        : "No office in it accepts anything that opens it.");
    } else if (this.ruleLoops >= MAX_LOOPS) parts.push("That is too many to check what opens them. Send fewer offices.");
    else if (loops.length) parts.push(`In ${ways.filter((list) => list.length).length} of them, an office accepts something else that leaves fewer loops.`);
    if (plan.status === "blocked") parts.push(`Out of reach for now: ${inWords(plan.cannot_reach.map(({ name }) => short(name, 80)), "and")}.`);
    else if (plan.status === "clear") parts.push(`This order works: ${plan.steps.map((step) => short(step.office, 80)).slice(0, 8).join(", then ")}${plan.steps.length > 8 ? ", and so on" : ""}.`);
    else parts.push("Everything wanted is already there.");
    if (outside.length) parts.push(`No office here gives ${inWords(outside.map(({ name }) => short(name, 80)), "or")}. If one of them does, under another name, a loop may be hidden.`);
    return parts.join(" ");
  }
}

/** "A, B or C". A long list is cut, and says so. */
function inWords(items, last) {
  const list = items.length > 5 ? [...items.slice(0, 5), `${items.length - 5} more`] : items;
  return list.length > 1 ? `${list.slice(0, -1).join(", ")} ${last} ${list.at(-1)}` : list[0];
}
