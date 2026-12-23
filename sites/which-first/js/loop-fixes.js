// Finds the one rule an office could change to remove a loop. No page code and no guessing:
// a fix is offered only after the changed files were checked again and have fewer loops.
//
// The change is always the same kind. The office already accepts a substitute, so it asks
// for that one first and accepts the old document instead. It accepts the same documents
// as before. Only which one it asks for first is different.
import { loopPicture } from "./graph-scene.js";
import { checkText } from "./requires-json/check-text.js";

const MAX_TRIES = 12; // Each try checks every file again.

/**
 * @param {object[]} files Valid, parsed requires.json files that form a loop together.
 * @param {object} loop One entry of checkText().loops: {edges, breaks}.
 * @param {number} loopCount How many loops the files have now.
 * @return {object[]} Each fix that works: {service, askedFor, substitute, field, office,
 *   files, loopsLeft}. "files" is a changed copy of all files, and "office" the changed one.
 */
export function findFixes(files, loop, loopCount) {
  return loop.breaks.slice(0, MAX_TRIES).flatMap((item) => {
    const fix = askForSubstitute(files, item);
    const { problem, graph, loops } = checkText(JSON.stringify(fix.files));
    return !problem && graph && loops.length < loopCount ? [{ ...fix, loopsLeft: loops.length }] : [];
  });
}

function askForSubstitute(files, { service: key, askedFor, substitute }) {
  const changed = structuredClone(files);
  const office = changed.find((file) => file.services.some((service) => `${file.organization.id}/${service.id}` === key));
  const s = office.services.findIndex((service) => `${office.organization.id}/${service.id}` === key);
  const service = office.services[s];
  const n = service.needs.findIndex((need) => need.document === askedFor);
  const need = service.needs[n];
  const option = need.accepts_instead.find((entry) => entry.document === substitute);
  // A need has no note of its own, so the substitute's conditions move to the service.
  if (option.exception_notes) {
    const note = `${office.documents[substitute]}: ${option.exception_notes}`;
    service.exception_notes = [service.exception_notes, note].filter(Boolean).join(" ");
  }
  need.document = substitute;
  need.accepts_instead = need.accepts_instead.map((entry) => (entry === option ? { document: askedFor } : entry));
  return { service: key, askedFor, substitute, field: `services[${s}].needs[${n}].document`, office, files: changed };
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
