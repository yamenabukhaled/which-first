// What the assistant can read and change on the validator page. Pure: it gets the offices'
// texts and returns plain objects. The page finds every loop and tries every change; the AI
// only turns the visitor's words into these arguments, and explains the answers.
import { findFixes, findOpenings, tryDocument } from "./loop-fixes.js";
import { missingAnswers } from "./file-errors.js";
import { addDocument, newOffice, readOffice, renameOffice, renameService } from "./office-data.js";
import { checkFiles, documentIdFor, findLookalikes, officeName, visitOrder } from "./office-files.js";
import { conditionText } from "./requires-json/conditions.js";
import { listOutsideDocuments } from "./requires-json/graph.js";

const MAX_LOOPS = 6; // Trying changes for each loop checks every file again.
const plain = (text) => String(text ?? "").trim().toLowerCase();
const refuse = (reason) => ({ ok: false, reason });
const filesOf = ({ files, used }) => used.map((index) => files[index].file);

/**
 * Everything the assistant may say about the page, by name instead of by id.
 *
 * @param {string[]} texts One requires.json for each office.
 * @param {object} answers {isExample, different, brought}: what the visitor told the page.
 *   "different" holds pairs of ids that are not one document, "brought" ids people have.
 */
export function describeOffices(texts, { isExample = false, different = new Set(), brought = new Set() } = {}) {
  const result = checkFiles(texts);
  const { files, problem, graph, loops } = result;
  const valid = filesOf(result);
  const named = (id) => graph.documents.get(id) || id;
  const outside = graph ? listOutsideDocuments(graph) : [];
  const order = graph && !loops.length ? visitOrder(graph) : null;
  return {
    page: "validator",
    is_example: isExample,
    offices: files.map((file, index) => ({
      office: file.name || `Office ${index + 1}`,
      state: file.draft ? "unfinished" : file.errors.length ? "has mistakes" : "complete",
      ...(file.draft && { still_needed: missingAnswers(file.errors) }),
      ...(!file.draft && file.errors.length && { mistakes: file.errors.map(({ label, reason, line }) => ({ mistake: label, reason, line })) }),
      services: servicesOf(texts[index]),
    })),
    problem,
    loops: loops.slice(0, MAX_LOOPS).map((loop) => describeLoop(valid, graph, loop, loops.length)),
    loop_count: loops.length,
    // "Not asked" must not read as "no": the assistant told visitors they had said so.
    documents_no_office_here_gives: outside.map((id) => ({ document: named(id), do_people_have_it: brought.has(id) ? "The visitor said yes." : "Nobody asked the visitor yet." })),
    order_for_people_who_have_what_they_need_from_elsewhere: order?.map((service) => `${service.organization.name}: ${service.name}`) || null,
    maybe_the_same_document: graph
      ? findLookalikes(valid, graph).filter((pair) => !different.has(`${pair.from} ${pair.to}`)).map((pair) => [pair.fromName, pair.toName])
      : [],
  };
}

function servicesOf(text) {
  const data = readOffice(text);
  if (!data) return [];
  const named = (id) => data.documents[id] || id;
  const condition = (note) => (note ? { condition: note } : {});
  return data.services.map((service) => ({
    name: service.name,
    needs: (service.needs || []).map((need) => ({
      document: named(need.document),
      accepts_instead: (need.accepts_instead || []).map((option) => ({
        document: named(option.document),
        ...condition(option.exception_notes),
        // Named, because a bare number of days read as a deadline for the substitute.
        ...(option.owed_within_days && { must_still_bring: { document: named(need.document), owed_within_days: option.owed_within_days } }),
      })),
    })),
    gives: (service.issues || []).map(named),
    ...condition(service.exception_notes),
  }));
}

/** A loop as sentences, one for each arrow. */
export function loopInWords(graph, edges) {
  const office = (key) => graph.services.get(key).organization.name;
  return edges.map((edge) => `${office(edge.from)} asks for ${graph.documents.get(edge.document) || edge.document}, which comes from ${office(edge.to)}`);
}

function describeLoop(files, graph, loop, loopCount) {
  const named = (id) => graph.documents.get(id) || id;
  const fixes = findFixes(files, loop, loopCount);
  return {
    in_words: loopInWords(graph, loop.edges),
    // Named for what they are: the offices accept these now, so no rule has to change.
    ways_out_today: fixes.map((fix) => ({
      office: fix.office.organization.name,
      already_accepts: named(fix.substitute),
      instead_of: named(fix.askedFor),
      ...(fix.condition && { condition: fix.condition }),
      loops_left: fix.loopsLeft,
    })),
    // Without a substitute, an office would need a new rule. Only the visitor can name one.
    ...(!fixes.length && {
      places_for_a_new_rule: findOpenings(graph, loop).map((opening) => ({ office: opening.office, instead_of: named(opening.askedFor), ideas: opening.ideas })),
    }),
  };
}

/** The page in one line, for an assistant that asked for the other page. */
export function summarizeOffices(texts) {
  const { loops } = checkFiles(texts);
  return { offices: texts.map((text, index) => officeName(text) || `Office ${index + 1}`), loop_count: loops.length };
}

/**
 * Work out what saving an office would do, without doing it. An office with the same name is
 * replaced, and keeps its ids and any condition that is not mentioned.
 *
 * @param {string[]} texts The offices on the page.
 * @param {object} wanted {office, services: [{name, needs: [{document, accepts_instead:
 *   [{document, condition, owed_within_days}]}], gives: [name], condition}]}
 * @return {object} {ok: true, text, index, removed} or {ok: false, reason}. "index" is the
 *   office it replaces, or -1. "removed" lists what the old version had and this one has not.
 */
export function planOffice(texts, { office = "", services = [] } = {}) {
  const name = office.trim();
  if (!name) return refuse("The office needs a name.");
  if (!services.length) return refuse(`Say at least one thing people get done at ${name}.`);
  const index = texts.findIndex((text) => plain(officeName(text)) === plain(name));
  const old = index < 0 ? null : readOffice(texts[index]);
  if (index >= 0 && !old) return refuse(`${name} has mistakes in its file. Fix those on the page first.`);
  const others = texts.filter((_, at) => at !== index).map(readOffice).filter(Boolean);

  const data = old ? structuredClone(old) : newOffice();
  if (!old) renameOffice(data, name, others.map((file) => file.organization.id));
  const known = old ? [old, ...others] : others; // Names already in use keep their ids.
  data.documents = {};
  data.services = [];
  for (const wanted of services) {
    const before = old?.services.find((service) => plain(service.name) === plain(wanted.name));
    const service = { ...(before || { id: "", name: "" }), needs: [], issues: [] };
    data.services.push(service);
    if (!before) renameService(data, service, wanted.name.trim());
    if (wanted.condition?.trim()) service.exception_notes = wanted.condition.trim();
    for (const need of wanted.needs || []) addNeed(data, service, need, before, known);
    for (const document of wanted.gives || []) addDocument(data, service, "issues", document, known);
  }

  const text = JSON.stringify(data, null, 2);
  const { errors } = checkFiles([text]).files[0];
  if (errors.length) return refuse(`${name} is not complete: ${missingAnswers(errors).join(", ") || errors.map((error) => error.reason).join(" ")}.`);
  if (old && JSON.stringify(old) === JSON.stringify(data)) return refuse(`${name} already looks like that. Nothing changed.`);
  return { ok: true, text, index, removed: old ? lost(old, data) : [] };
}

/** A planned office in the visitor's words, for the dialog that asks before it is saved. */
export function officeDetails({ text, index, removed }) {
  const { offices: [office] } = describeOffices([text]);
  const need = ({ document, accepts_instead: instead }) => [document, ...instead.map((option) => {
    const conditions = conditionText(option.condition || "", option.must_still_bring?.owed_within_days || 0, document);
    return option.document + (conditions ? ` (${conditions})` : "");
  })].join(", or ");
  const details = { [index < 0 ? "New office" : "Changes"]: office.office };
  for (const { name, needs, gives, condition } of office.services) {
    details[name] = `Bring: ${needs.map(need).join("; ") || "nothing"}. Leave with: ${gives.join(", ")}.${condition ? ` Condition: ${condition}` : ""}`;
  }
  if (removed.length) details["No longer there"] = removed.join(", ");
  return details;
}

function addNeed(data, service, wanted, before, known) {
  addDocument(data, service, "needs", wanted.document, known);
  const id = documentIdFor([data, ...known], wanted.document);
  const need = service.needs.find((entry) => entry.document === id);
  const oldNeed = before?.needs?.find((entry) => entry.document === id);
  for (const option of wanted.accepts_instead || []) {
    addDocument(data, service, need, option.document, known);
    const optionId = documentIdFor([data, ...known], option.document);
    const entry = need.accepts_instead?.find((other) => other.document === optionId);
    const oldEntry = oldNeed?.accepts_instead?.find((other) => other.document === optionId);
    const note = option.condition?.trim() || oldEntry?.exception_notes;
    const days = option.owed_within_days ?? oldEntry?.owed_within_days;
    if (entry && note) entry.exception_notes = note;
    if (entry && days) entry.owed_within_days = days; // 0 takes an old deadline away.
  }
}

/**
 * What a new version of an office leaves out, in words. An AI can drop a rule by mistake, so
 * the visitor sees each one, also when the document is still used somewhere else.
 */
function lost(old, data) {
  const gone = Object.keys(old.documents).filter((id) => !data.documents[id]);
  const list = gone.map((id) => old.documents[id]);
  const say = (id, words) => { if (!gone.includes(id)) list.push(words); };
  const named = (id) => old.documents[id] || id;
  const services = old.services.filter((before) => {
    const after = data.services.find((service) => service.id === before.id);
    if (!after) return true;
    for (const id of before.issues || []) if (!after.issues.includes(id)) say(id, `${named(id)}, from what "${before.name}" gives`);
    for (const need of before.needs || []) {
      const now = after.needs.find((entry) => entry.document === need.document);
      if (!now) say(need.document, `the need for ${named(need.document)} in "${before.name}"`);
      for (const option of now ? need.accepts_instead || [] : []) {
        const kept = now.accepts_instead?.find((entry) => entry.document === option.document);
        if (!kept) say(option.document, `${named(option.document)} instead of ${named(need.document)}`);
        else if (option.owed_within_days && !kept.owed_within_days) list.push(`the deadline to bring the ${named(need.document)}`);
      }
    }
    return false;
  });
  return [...services.flatMap((service) => [service.name, service.exception_notes && `its condition "${service.exception_notes}"`]), ...list].filter(Boolean);
}

/**
 * Find the rule change the visitor means, and try it.
 *
 * @param {object} wanted {office, ask_first, instead_of}, all names.
 * @return {object} {ok: true, fix, files, graph, edges, isNew} or {ok: false, reason}.
 *   "isNew" means the office does not accept that document today.
 */
export function planRuleChange(texts, { office = "", ask_first: first = "", instead_of: instead = "" } = {}) {
  const result = checkFiles(texts);
  const { graph, loops } = result;
  if (!loops.length) return refuse("There is no loop on this page to open.");
  if (!first.trim()) return refuse("Name the document the office should ask for first.");
  const files = filesOf(result);
  const isWanted = (fix) => plain(fix.office.organization.name) === plain(office)
    && plain(graph.documents.get(fix.substitute)) === plain(first)
    && plain(graph.documents.get(fix.askedFor)) === plain(instead);
  for (const loop of loops.slice(0, MAX_LOOPS)) {
    const fix = findFixes(files, loop, loops.length).find(isWanted);
    if (fix) return { ok: true, fix, files, graph, edges: loop.edges, isNew: false };
  }
  for (const loop of loops.slice(0, MAX_LOOPS)) {
    const opening = findOpenings(graph, loop).find((item) => plain(item.office) === plain(office) && plain(graph.documents.get(item.askedFor)) === plain(instead));
    const fix = opening && tryDocument(files, opening, first, loops.length);
    if (fix) return { ok: true, fix, files, graph, edges: loop.edges, isNew: true };
  }
  return refuse(`That would not open the loop. Use the names from this page: an office in the loop, the document it asks for now, and one that comes from outside the loop.`);
}
