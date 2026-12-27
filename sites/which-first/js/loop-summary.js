// The result in plain words, ready to send to the people who can change the rules.
import { shortName } from "./graph-scene.js";

/**
 * @param {object} graph From buildGraph(), before any change.
 * @param {object[]} edges One loop from findLoops().
 * @param {object} more {fixes} still to choose from, or {fix, order} once one was chosen.
 *   "order" holds the offices' names, first to last. Leave it out while another loop remains.
 * @return {string} Plain text, without JSON or ids.
 */
export function loopSummary(graph, edges, { fixes = [], fix = null, order = [] } = {}) {
  const named = (id) => shortName(graph.documents.get(id) || id);
  const office = (key) => graph.services.get(key).organization.name;
  const offices = new Set(edges.map((edge) => office(edge.from))).size;
  const today = (fix ? [fix] : fixes).filter((item) => !item.isNew); // Ways out that need no new rule.
  const lines = [
    (offices === 1
      ? `The paperwork at ${office(edges[0].from)} goes in a circle${today.length ? "" : ", so nobody can finish it"}`
      : `The paperwork of ${offices} offices goes in a circle: each one waits for another${today.length ? "" : ", so nobody can go first"}`) + ".",
    "",
    ...edges.map((edge) => `- ${office(edge.from)} (${graph.services.get(edge.from).name}) asks for: ${named(edge.document)}. It comes from ${office(edge.to)}.`),
    "",
  ];
  const thenOrder = order.length ? [`Then this order works: ${order.join(", then ")}.`] : [];
  if (today.length) {
    lines.push(
      today.length === 1 ? "There is already a way out:" : "There are already ways out:",
      ...today.map((item) => `- ${wayOut(item)}`),
      ...thenOrder,
      "Someone who has none of these documents is still stuck.",
    );
    if (fix) lines.push("", `It would be easier to find if ${fix.office.organization.name} asked for ${named(fix.substitute)} first, and still accepted ${named(fix.askedFor)}.`);
  } else if (fix) {
    lines.push(`One new rule would open it. ${newRule(fix)}`, ...thenOrder);
  } else {
    lines.push("No office in the circle accepts anything else today. One of them would have to ask for a document from outside it first.");
  }
  return lines.join("\n");
}

function wayOut({ office, substitute, askedFor, condition }) {
  const named = (id) => shortName(office.documents[id]);
  return `${office.organization.name} accepts ${named(substitute)} instead of ${named(askedFor)}.${condition ? ` ${condition}` : ""}`;
}

function newRule({ office, substitute, askedFor }) {
  const named = (id) => shortName(office.documents[id]);
  return `${office.organization.name} asks for ${named(substitute)} first, and still accepts ${named(askedFor)}.`;
}
