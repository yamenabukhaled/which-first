// The files in the validator, as plain data: one text for each office. It checks them one by
// one, then together, and finds documents that may be the same under two names. No page code.
import { explainText } from "./file-errors.js";
import { checkText } from "./requires-json/check-text.js";
import { listOutsideDocuments } from "./requires-json/graph.js";
import { idFrom } from "./validator-text.js";

const pretty = (value) => JSON.stringify(value, null, 2);

/** A text that holds a list of files becomes one text for each. Any other text stays as it is. */
export function splitText(text) {
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) && parsed.length ? parsed.map(pretty) : [text];
  } catch {
    return [text];
  }
}

/**
 * Check each text on its own, then the valid ones together.
 *
 * @param {string[]} texts One requires.json for each office.
 * @return {object} {files, used, problem, graph, loops}.
 *   files    for each text: {name, errors, draft, file}, as in explainText().
 *   used     the places of the files that were checked together: all of them, or all but
 *            half-filled ones. Empty while any file has a mistake.
 *   problem  why those files cannot be used together, or "".
 *   graph, loops  as in checkText().
 */
export function checkFiles(texts) {
  const files = texts.map((text) => ({ name: officeName(text), ...explainText(text) }));
  const used = files.some((entry) => entry.errors.length && !entry.draft) ? [] : files.flatMap((entry, index) => (entry.file ? [index] : []));
  if (!used.length) return { files, used, problem: "", graph: null, loops: [] };
  const { problem, graph, loops } = checkText(JSON.stringify(used.map((index) => files[index].file)));
  return { files, used, problem, graph, loops };
}

/** Two different offices with one id, as [first, second] places in "files", or null. */
export function sharedId(files) {
  for (let second = 1; second < files.length; second += 1) {
    const first = files.findIndex((file) => file.organization.id === files[second].organization.id);
    if (first < second) return [first, second];
  }
  return null;
}

/**
 * An order in which someone can visit every service, using only documents they already have
 * from elsewhere and those they collect on the way. Null when there is none.
 */
export function visitOrder(graph) {
  const held = new Set(listOutsideDocuments(graph));
  const left = [...graph.services.values()];
  const order = [];
  while (left.length) {
    const next = left.findIndex((service) => service.needs.every((need) => held.has(need.document)));
    if (next < 0) return null;
    const [service] = left.splice(next, 1);
    service.issues.forEach((id) => held.add(id));
    order.push(service);
  }
  return order;
}

/** The id these files already use for a document's name, or a new one. */
export function documentIdFor(files, name) {
  const lists = files.map((file) => file?.documents || {});
  const wanted = name.trim().toLowerCase();
  for (const documents of lists) {
    const known = Object.entries(documents).find(([, other]) => String(other).trim().toLowerCase() === wanted);
    if (known) return known[0];
  }
  const base = idFrom(name) || "document";
  let id = base;
  for (let n = 2; lists.some((documents) => documents[id]); n += 1) id = `${base}_${n}`;
  return id;
}

/** The office's name, or "" while the text has none. */
export function officeName(text) {
  try {
    const name = JSON.parse(text)?.organization?.name;
    return typeof name === "string" ? name.trim() : "";
  } catch {
    return "";
  }
}

// ---- One document under two names. Files only connect when they use the same id, so a
// loop stays hidden when one office writes "room_contract" and another "housing_contract".

// Words that say little about which document it is.
const COMMON = new Set("a an the of for from my your and or letter document proof confirmation copy certificate form paper card id official original signed".split(" "));

/**
 * Find documents that somebody asks for and nobody here issues, but that sound like one that
 * is issued. These are questions for a person, never answers.
 *
 * @return {object[]} {from, to, fromName, toName, neededBy, issuedBy}, with ids and names.
 */
export function findLookalikes(files, graph) {
  const issued = [...graph.issuers.keys()];
  return listOutsideDocuments(graph).flatMap((from) => {
    const best = issued
      // An office that lists both in one file knows them as two documents.
      .filter((to) => !files.some((file) => file.documents[from] && file.documents[to]))
      .map((to) => ({ to, score: likeness(namesOf(files, from), namesOf(files, to)) }))
      .sort((a, b) => b.score - a.score)[0];
    return best?.score >= 0.5 && mergeDocument(files, from, best.to) ? [describePair(files, graph, from, best.to)] : [];
  });
}

export function describePair(files, graph, from, to) {
  return {
    from,
    to,
    fromName: graph.documents.get(from),
    toName: graph.documents.get(to),
    neededBy: files.filter((file) => file.documents[from]).map((file) => file.organization.name),
    issuedBy: graph.services.get(graph.issuers.get(to)[0]).organization.name,
  };
}

/** Everything these files call a document: its id in words, and each name without its brackets. */
function namesOf(files, id) {
  return [id.replaceAll("_", " "), ...files.map((file) => file.documents[id]).filter(Boolean).map((name) => name.replace(/\(.*?\)/g, ""))];
}

/** From 0 to 1: how much of the longer name two documents share, at best. */
function likeness(first, second) {
  const words = (name) => [...new Set(name.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].map((word) => word.replace(/(?<=\p{L}{3})s$/u, ""));
  let best = 0;
  for (const a of first.map(words)) {
    for (const b of second.map(words)) {
      if (a.length && [...a].sort().join() === [...b].sort().join()) return 1;
      const [x, y] = [a, b].map((list) => list.filter((word) => !COMMON.has(word)));
      if (x.length && y.length) best = Math.max(best, x.filter((word) => y.includes(word)).length / Math.max(x.length, y.length));
    }
  }
  return best;
}

/**
 * Use one id for a document that has two. Each office keeps its own readable name.
 *
 * @return {object[]|null} Changed copies of the files, or null if they would not be valid.
 */
export function mergeDocument(files, from, to) {
  const swap = (id) => (id === from ? to : id);
  const changed = structuredClone(files).map((file) => ({
    ...file,
    documents: Object.fromEntries(Object.entries(file.documents).map(([id, name]) => [swap(id), name])),
    services: file.services.map((service) => ({
      ...service,
      needs: service.needs.map((need) => ({
        ...need,
        document: swap(need.document),
        ...(need.accepts_instead && { accepts_instead: need.accepts_instead.map((option) => ({ ...option, document: swap(option.document) })) }),
      })),
      issues: service.issues.map(swap),
    })),
  }));
  const { files: results, problem } = checkText(JSON.stringify(changed));
  return problem || results.some((file) => file.errors.length) ? null : changed;
}
