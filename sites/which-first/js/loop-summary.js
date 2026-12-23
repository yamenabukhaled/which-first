// The result in plain words, ready to send to the people who can change the rules.
import { shortName } from "./graph-scene.js";

/**
 * @param {object} graph From buildGraph(), before any change.
 * @param {object[]} edges One loop from findLoops().
 * @param {object} more {fixes} still to choose from, or {fix, order} once one was tried.
 *   "order" holds the offices' names, first to last.
 * @return {string} Plain text, without JSON or ids.
 */
export function loopSummary(graph, edges, { fixes = [], fix = null, order = [] } = {}) {
  const named = (id) => shortName(graph.documents.get(id) || id);
  const office = (key) => graph.services.get(key).organization.name;
  const offices = new Set(edges.map((edge) => office(edge.from))).size;
  const lines = [
    offices === 1
      ? `The paperwork at ${office(edges[0].from)} goes in a circle, so nobody can finish it.`
      : `The paperwork of ${offices} offices goes in a circle: each one waits for another, so nobody can go first.`,
    "",
    ...edges.map((edge) => `- ${office(edge.from)} (${graph.services.get(edge.from).name}) asks for: ${named(edge.document)}. It comes from ${office(edge.to)}.`),
    "",
  ];
  if (fix) {
    lines.push(`One change would open it. ${change(fix)}`, `Then this order works: ${order.join(", then ")}.`);
  } else if (fixes.length) {
    lines.push(fixes.length === 1 ? "One change would open it:" : "Any one of these changes would open it:", ...fixes.map((item) => `- ${change(item)}`));
  } else {
    lines.push("No office in the circle accepts anything else today. One of them would have to ask for a document from outside it first.");
  }
  return lines.join("\n");
}

function change({ office, substitute, askedFor }) {
  const named = (id) => shortName(office.documents[id]);
  return `${office.organization.name} asks for ${named(substitute)} first, and still accepts ${named(askedFor)}.`;
}
