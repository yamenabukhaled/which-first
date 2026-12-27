// Finds the ways out of a loop. No page code and no guessing: one is offered only after the
// changed files were checked again and have fewer loops.
//
// Often an office already accepts a substitute. Then people who have it can go there first
// today, and no rule has to change. To check that, the office asks for the substitute first
// and accepts the old document instead. The office can also really do that, so that nobody
// misses the way out. When no office accepts anything that helps, one of them needs a new rule.
import { loopPicture } from "./graph-scene.js";
import { documentIdFor } from "./office-files.js";
import { conditionText } from "./requires-json/conditions.js";
import { checkText } from "./requires-json/check-text.js";
import { listOutsideDocuments } from "./requires-json/graph.js";

const MAX_TRIES = 12; // Each try checks every file again.

/**
 * @param {object[]} files Valid, parsed requires.json files that form a loop together.
 * @param {object} loop One entry of checkText().loops: {edges, breaks}.
 * @param {number} loopCount How many loops the files have now.
 * @return {object[]} Each way out that exists today: {service, askedFor, substitute, condition,
 *   field, office, files, loopsLeft}. "condition" is what the office says about the substitute.
 *   "files" is a copy of all files where the office asks for it first, and "office" the changed one.
 */
export function findFixes(files, loop, loopCount) {
  return loop.breaks.slice(0, MAX_TRIES).flatMap((item) => checked(askForSubstitute(files, item), loopCount) || []);
}

/**
 * When no office accepts anything that helps, one of them would need a new rule. List where,
 * with documents people already bring to these offices from elsewhere.
 *
 * @return {object[]} For each arrow of the loop: {service, askedFor, office, ideas}. "ideas"
 *   are document names. The page asks, because only the office can say what it would accept.
 */
export function findOpenings(graph, loop) {
  const outside = listOutsideDocuments(graph);
  return loop.edges.map((edge) => {
    const service = graph.services.get(edge.from);
    const known = service.needs.flatMap((need) => [need.document, ...(need.accepts_instead || []).map((option) => option.document)]);
    return {
      service: edge.from,
      askedFor: edge.document,
      office: service.organization.name,
      ideas: outside.filter((id) => !known.includes(id)).map((id) => graph.documents.get(id)),
    };
  });
}

/**
 * Try a document that an office does not accept today.
 *
 * @param {string} name The document, in the visitor's words.
 * @return {object|null} A fix as in findFixes(), with isNew because it needs a new rule, or null
 *   if the loop would still be there.
 */
export function tryDocument(files, { service, askedFor }, name, loopCount) {
  const id = documentIdFor(files, name);
  const changed = structuredClone(files);
  const { office, need } = locate(changed, service, askedFor);
  if (!office.documents[id]) office.documents[id] = name.trim();
  if (!need.accepts_instead?.some((option) => option.document === id)) need.accepts_instead = [...(need.accepts_instead || []), { document: id }];
  const fix = checked(askForSubstitute(changed, { service, askedFor, substitute: id }), loopCount);
  return fix && { ...fix, isNew: true };
}

/** Only a fix that leaves every file valid and fewer loops is worth showing. */
function checked(fix, loopCount) {
  const { problem, graph, loops } = checkText(JSON.stringify(fix.files));
  return !problem && graph && loops.length < loopCount ? { ...fix, loopsLeft: loops.length } : null;
}

function locate(files, key, askedFor) {
  const office = files.find((file) => file.services.some((service) => `${file.organization.id}/${service.id}` === key));
  const s = office.services.findIndex((service) => `${office.organization.id}/${service.id}` === key);
  const service = office.services[s];
  const n = service.needs.findIndex((need) => need.document === askedFor);
  return { office, service, need: service.needs[n], field: `services[${s}].needs[${n}].document` };
}

function askForSubstitute(files, { service: key, askedFor, substitute }) {
  const changed = structuredClone(files);
  const { office, service, need, field } = locate(changed, key, askedFor);
  const option = need.accepts_instead.find((entry) => entry.document === substitute);
  // A need has no note of its own, so the substitute's conditions move to the service.
  const condition = conditionText(option.exception_notes || "", option.owed_within_days || 0, office.documents[askedFor]);
  if (condition) {
    const note = `${office.documents[substitute]}: ${condition}`;
    service.exception_notes = [service.exception_notes, note].filter(Boolean).join(" ");
  }
  need.document = substitute;
  need.accepts_instead = need.accepts_instead.map((entry) => (entry === option ? { document: askedFor } : entry));
  return { service: key, askedFor, substitute, condition, field, office, files: changed };
}

/**
 * Picture a removed loop for GraphView: the loop, the arrow that is gone, and the order
 * the same services have now, starting with the one that changed.
 */
export function fixedScene(graph, edges, fix, logoOf) {
  const loop = loopPicture(graph, edges, logoOf);
  const start = loop.nodes.findIndex((node) => node.id === fix.service);
  const nodes = [...loop.nodes.slice(start), ...loop.nodes.slice(0, start)]
    .map((node, index) => ({ ...node, state: index === 0 ? "next" : "later", badge: String(index + 1) }));
  const isGone = (edge) => edge.to === fix.service && edge.document === fix.askedFor;
  return {
    mode: "path",
    title: "Loop removed",
    detail: "",
    nodes,
    edges: loop.edges.filter((edge) => !isGone(edge)),
    loop,
    broken: loop.edges.filter(isGone).map((edge) => `${edge.from}>${edge.to}:${edge.document}`),
  };
}
