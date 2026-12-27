// Turns the planner's answer into a picture to draw: which nodes, which arrows, which
// headline. No DOM and no decisions of its own, so tests can check every checklist.
//
// An arrow points the way a document travels: from the office that issues it to the
// office that asks for it. That is the reverse of the engine's edges ("A needs B").

import { readableDay } from "./receipts.js";

export const shortName = (name) => name.replace(/\s*\(.*\)$/, ""); // "Utility bill (proof…)" -> "Utility bill"
export const edgeKey = (edge) => `${edge.from}>${edge.to}:${edge.document}`;

/**
 * Picture one loop.
 *
 * @param {object} graph From buildGraph().
 * @param {object[]} loop One loop from findLoops().
 * @param {function} logoOf Gives a logo address for an organization id, or "".
 * @return {{nodes: object[], edges: object[]}} Nodes in the order the documents travel.
 */
export function loopPicture(graph, loop, logoOf = () => "") {
  const [first, ...rest] = loop.map((edge) => edge.from);
  return {
    nodes: [first, ...rest.reverse()].map((key) => node(graph, key, logoOf, "waiting")),
    edges: loop.map((edge) => arrow(graph, edge.to, edge.from, edge.document)),
  };
}

function node(graph, key, logoOf, state, badge = "") {
  const service = graph.services.get(key);
  return { id: key, title: service.organization.name, subtitle: service.name, logo: logoOf(service.organization.id), state, badge };
}

function arrow(graph, from, to, document) {
  return { from, to, document, label: shortName(graph.documents.get(document) || document) };
}

/**
 * Picture the planner's current answer.
 *
 * @param {Planner} planner With its rules loaded.
 * @return {object} {mode, title, detail, nodes, edges, loop, broken}
 *   mode    "loop" (nobody can go first), "path" (steps to follow), "stuck" (no loop is in
 *           the way, but something is missing), "owed" (every document is there, but an
 *           office still waits for one) or "done".
 *   edges   an edge with "promise" points back to an office that made an exception.
 *   loop    in "path" mode, the picture of the loop that these documents break, or null.
 *   broken  the edgeKey() of each arrow in that loop that a substitute replaces.
 */
export function planScene(planner) {
  const { graph } = planner;
  const plan = planner.plan();
  const held = new Set(planner.held());
  const logoOf = (organization) => planner.partners.find((partner) => partner.organization === organization)?.logo || "";
  const make = (key, state, badge) => node(graph, key, logoOf, state, badge);
  const loops = planner.loops();
  // In the order they were confirmed. Offices never confirmed here (order -1) come first.
  const order = (key) => planner.receipts.findIndex((receipt) => receipt.key === key);
  const finished = planner.finished();

  if (plan.status === "done") {
    const issuers = [...new Set(planner.goals.flatMap((goal) => graph.issuers.get(goal) || []))];
    const nodes = issuers.sort((a, b) => order(a) - order(b)).map((key) => make(key, "done", "✓"));
    const owed = planner.promises();
    if (owed.length) {
      const [{ document, service, due }] = owed;
      const rest = owed.length > 1 ? `, and ${owed.length - 1} more` : "";
      return scene("owed", "One thing left", `You have every document. ${planner.partnerOf(service).name} still needs your ${shortName(planner.documentName(document))} by ${readableDay(due)}${rest}.`, nodes, promiseArrows(planner, nodes));
    }
    const kept = planner.confirmed().some((receipt) => receipt.completed);
    return scene("done", "All done", kept ? "You have everything, and nothing is owed. The loop is closed for good." : "You already have everything. Nothing left to do.", nodes);
  }

  if (plan.status === "blocked") {
    // A loop is only in the way while none of its substitutes can be used.
    const live = loops.find((loop) => loop.breaks.every((item) => item.status === "missing"));
    if (live) {
      const offices = new Set(live.edges.map((edge) => graph.services.get(edge.from).organization.id)).size;
      const picture = loopPicture(graph, live.edges, logoOf);
      return scene("loop", "Circular loop detected", `Still blocked: ${offices} offices are each waiting for another one.`, picture.nodes, picture.edges);
    }
    const waiting = new Set(plan.missingGoals.flatMap((goal) => graph.issuers.get(goal) || []));
    const stuck = plan.stuck.filter((entry) => waiting.has(entry.service)).map((entry) => make(entry.service, "stuck", "?"));
    return scene("stuck", "Something is missing", "Still blocked: no loop is in the way now, but you need one more thing.", stuck);
  }

  // "clear": finished offices first, then the planner's steps in the planner's order.
  const nodes = [
    ...finished.map((key) => make(key, "done", "✓")),
    ...plan.steps.map((step, index) => make(step.service, index === 0 ? "next" : "later", String(planner.stepsBefore() + index + 1))),
  ];
  const edges = [];
  plan.steps.forEach((step, index) => {
    const before = [...plan.steps.slice(0, index).map((earlier) => earlier.service).reverse(), ...finished];
    for (const use of step.uses) {
      const issuer = before.find((key) => graph.services.get(key).issues.includes(use.document));
      if (issuer) edges.push(arrow(graph, issuer, step.service, use.document));
    }
  });
  edges.push(...promiseArrows(planner, nodes));
  const swap = findSwap(plan, loops);
  const count = plan.steps.length === 1 ? "1 step" : `${plan.steps.length} steps`;
  if (!swap) return scene("path", "Clear path", `No loop is left. ${count} to go.`, nodes, edges);

  const { loop, step, use } = swap;
  const office = planner.partnerOf(step.service).name;
  const source = held.has(use.document) ? "your" : "a";
  const picture = loopPicture(graph, loop.edges, logoOf);
  return {
    ...scene("path", `Loop broken at ${office}`, `${office} accepts ${source} ${shortName(planner.documentName(use.document))} instead of the ${shortName(planner.documentName(use.askedFor))}.`, nodes, edges),
    loop: { ...picture, nodes: withCaptions(picture.nodes) },
    broken: picture.edges.filter((edge) => edge.to === step.service && edge.document === use.askedFor).map(edgeKey),
  };
}

/** The arrows that bring an owed document back, for the offices in the picture. */
function promiseArrows(planner, nodes) {
  const shown = new Set(nodes.map((node) => node.id));
  return planner.promises()
    .filter(({ from, service }) => from !== service && shown.has(from) && shown.has(service))
    .map(({ from, service, document, due, withinDays }) => {
      const edge = arrow(planner.graph, from, service, document);
      return { ...edge, promise: true, paper: edge.label, label: due ? `Owed by ${readableDay(due)}` : `Owed within ${withinDays} days` };
    });
}

/** The plan's own step that replaces a document of a loop, with that loop. */
function findSwap(plan, loops) {
  for (const loop of loops) {
    for (const step of plan.steps) {
      const use = step.uses.find((item) => item.substitute
        && loop.edges.some((edge) => edge.from === step.service && edge.document === item.askedFor));
      if (use) return { loop, step, use };
    }
  }
  return null;
}

/** The step cards name each service, so under an office it is needed only to tell two visits apart. */
function withCaptions(nodes) {
  return nodes.map((item) => ({ ...item, caption: nodes.some((other) => other !== item && other.title === item.title) ? item.subtitle : "" }));
}

function scene(mode, title, detail, nodes, edges = []) {
  return { mode, title, detail, nodes: withCaptions(nodes), edges, loop: null, broken: [] };
}
