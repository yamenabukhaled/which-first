// The loop-finder and planner. Plain, deterministic JavaScript: no AI, no network, no DOM.
// Nothing here knows about banks or landlords. It only reads requires.json files.
//
// Words used below
//   service  one thing an organization does, such as "Open an account". A graph node.
//   edge     service A -> service B: A needs a document that B issues, so B comes first.
//   loop     edges that lead back to where they started: nobody can go first.
//   break    a loop edge whose document has an accepted substitute.

// The exact shortest-plan search looks at sets of finished services, which doubles with
// each service. Above this many, makePlan() returns a correct order that may be longer.
const EXACT_SEARCH_LIMIT = 14;
// A guard against hostile or huge input. Real paperwork has a handful of loops.
const MAX_LOOPS = 200;

/**
 * Combine requires.json files into one graph. Validate each file first.
 *
 * @param {object[]} files Valid, parsed requires.json files.
 * @return {{documents: Map, services: Map, issuers: Map}} Document names by id; services
 *   by key ("organization/service"); and, for each document, the services that issue it.
 */
export function buildGraph(files) {
  const documents = new Map();
  const services = new Map();
  const issuers = new Map();
  for (const file of files) {
    for (const [id, name] of Object.entries(file.documents)) {
      if (!documents.has(id)) documents.set(id, name);
    }
    for (const service of file.services) {
      const key = `${file.organization.id}/${service.id}`;
      if (services.has(key)) throw new Error(`Two files define ${key}.`);
      services.set(key, { ...service, key, organization: file.organization });
      for (const document of service.issues) {
        if (!issuers.has(document)) issuers.set(document, []);
        issuers.get(document).push(key);
      }
    }
  }
  return { documents, services, issuers };
}

/**
 * List the "must come first" edges, using only the documents each service asks for by
 * default. A document the visitor already holds creates no edge.
 *
 * @param {object} graph From buildGraph().
 * @param {Iterable<string>} held Document ids the visitor holds.
 * @return {{from: string, to: string, document: string}[]} The edges.
 */
export function listEdges(graph, held = []) {
  const have = new Set(held);
  const edges = [];
  for (const service of graph.services.values()) {
    for (const need of service.needs) {
      if (have.has(need.document)) continue;
      for (const issuer of graph.issuers.get(need.document) || []) {
        edges.push({ from: service.key, to: issuer, document: need.document });
      }
    }
  }
  return edges;
}

/**
 * Find every loop. Each one is reported once, starting at its earliest service.
 *
 * @param {object} graph From buildGraph().
 * @param {Iterable<string>} held Document ids the visitor holds.
 * @return {object[][]} Each loop as its list of edges, in order.
 */
export function findLoops(graph, held = []) {
  const outgoing = new Map([...graph.services.keys()].map((key) => [key, []]));
  for (const edge of listEdges(graph, held)) outgoing.get(edge.from).push(edge);
  const order = [...graph.services.keys()];
  const loops = [];

  order.forEach((start, startIndex) => {
    // Only visit services after `start`, so a loop is found only from its first service.
    const allowed = new Set(order.slice(startIndex));
    const canReturn = reachesStart(start, outgoing, allowed);
    const path = [];
    const onPath = new Set();
    const walk = (key) => {
      onPath.add(key);
      for (const edge of outgoing.get(key)) {
        if (loops.length >= MAX_LOOPS) break;
        if (edge.to === start) loops.push([...path, edge]);
        else if (canReturn.has(edge.to) && !onPath.has(edge.to)) {
          path.push(edge);
          walk(edge.to);
          path.pop();
        }
      }
      onPath.delete(key);
    };
    walk(start);
  });
  return loops;
}

/** Which allowed services have some route back to `start`. Skips dead ends early. */
function reachesStart(start, outgoing, allowed) {
  const incoming = new Map();
  for (const key of allowed) {
    for (const edge of outgoing.get(key)) {
      if (!incoming.has(edge.to)) incoming.set(edge.to, []);
      incoming.get(edge.to).push(key);
    }
  }
  const found = new Set([start]);
  const queue = [start];
  while (queue.length) {
    for (const key of incoming.get(queue.pop()) || []) {
      if (!found.has(key)) {
        found.add(key);
        queue.push(key);
      }
    }
  }
  return found;
}

/**
 * For each edge of a loop, list the accepted substitutes and whether each can be used.
 *
 * @param {object} graph From buildGraph().
 * @param {object[]} loop One loop from findLoops().
 * @param {Iterable<string>} held Document ids the visitor holds.
 * @return {object[]} One entry per edge and substitute: {service, askedFor, substitute,
 *   note, status}. Status is "held", "obtainable" (a service can issue it, starting from
 *   what the visitor holds) or "missing".
 */
export function findBreaks(graph, loop, held = []) {
  const have = new Set(held);
  const reachable = reachableFrom(graph, have);
  const breaks = [];
  for (const edge of loop) {
    const service = graph.services.get(edge.from);
    const need = service.needs.find((entry) => entry.document === edge.document);
    for (const option of need.accepts_instead || []) {
      let status = "missing";
      if (have.has(option.document)) status = "held";
      else if (reachable.documents.has(option.document)) status = "obtainable";
      breaks.push({
        service: edge.from,
        askedFor: edge.document,
        substitute: option.document,
        note: option.exception_notes || "",
        status,
      });
    }
  }
  return breaks;
}

/**
 * Work out what to do first, second, third.
 *
 * @param {object} graph From buildGraph().
 * @param {Iterable<string>} held Document ids the visitor holds.
 * @param {string[]} goals Document ids the visitor wants to end up with.
 * @return {object} {status, steps, missingGoals, stuck, unlocks, shortest}.
 *   status    "done" (every goal is held), "clear" (steps reach every goal) or "blocked".
 *   steps     in order: {service, uses: [{askedFor, document, substitute, note}], issues}.
 *             When blocked, the steps that are still possible toward the reachable goals.
 *   stuck     when blocked, each unreachable service with the documents it still lacks.
 *   unlocks   when blocked, the smallest sets of outside documents that would unblock it.
 */
export function makePlan(graph, held, goals) {
  const have = new Set(held);
  const wanted = [...new Set(goals)];
  const open = wanted.filter((goal) => !have.has(goal));
  if (!open.length) return { status: "done", steps: [], missingGoals: [], stuck: [], unlocks: [], shortest: true };

  const reachable = reachableFrom(graph, have);
  const reachableGoals = open.filter((goal) => reachable.documents.has(goal));
  const missingGoals = open.filter((goal) => !reachable.documents.has(goal));
  const { steps, shortest } = orderSteps(graph, have, reachableGoals, reachable.order);
  if (!missingGoals.length) return { status: "clear", steps, missingGoals, stuck: [], unlocks: [], shortest };
  return {
    status: "blocked",
    steps,
    missingGoals,
    stuck: listStuck(graph, reachable),
    unlocks: findUnlocks(graph, have, missingGoals),
    shortest,
  };
}

/**
 * Pick what the visitor hands over for each need: the document asked for if they have it,
 * otherwise the first accepted substitute they have.
 *
 * @param {object} service A service from the graph.
 * @param {Set<string>} have Document ids available now.
 * @return {object[]|null} One entry per need, or null when some need is not covered.
 */
export function coverNeeds(service, have) {
  const uses = [];
  for (const need of service.needs) {
    if (have.has(need.document)) {
      uses.push({ askedFor: need.document, document: need.document, substitute: false, note: "" });
      continue;
    }
    const option = (need.accepts_instead || []).find((entry) => have.has(entry.document));
    if (!option) return null;
    uses.push({ askedFor: need.document, document: option.document, substitute: true, note: option.exception_notes || "" });
  }
  return uses;
}

/** Keep doing every service that is ready until nothing new opens up. */
function reachableFrom(graph, have) {
  const documents = new Set(have);
  const order = [];
  let progress = true;
  while (progress) {
    progress = false;
    for (const service of graph.services.values()) {
      if (order.includes(service.key) || !coverNeeds(service, documents)) continue;
      order.push(service.key);
      service.issues.forEach((id) => documents.add(id));
      progress = true;
    }
  }
  return { documents, order };
}

/**
 * Order the steps to a set of reachable goals. Breadth-first over "which services are
 * finished", so the first level that reaches the goals has the fewest steps. Within a
 * level, fewer substitutes win, then the order of the files.
 */
function orderSteps(graph, have, goals, reachableOrder) {
  if (!goals.length) return { steps: [], shortest: true };
  const toSteps = (keys) => {
    const documents = new Set(have);
    return keys.map((key) => {
      const service = graph.services.get(key);
      const uses = coverNeeds(service, documents);
      service.issues.forEach((id) => documents.add(id));
      return { service: key, uses, issues: [...service.issues] };
    });
  };
  if (reachableOrder.length > EXACT_SEARCH_LIMIT) return { steps: toSteps(reachableOrder), shortest: false };

  const keys = [...graph.services.keys()].filter((key) => reachableOrder.includes(key));
  let level = new Map([["", { path: [], documents: have, substitutes: 0 }]]);
  while (level.size) {
    let best = null;
    for (const state of level.values()) {
      if (goals.every((goal) => state.documents.has(goal)) && (!best || state.substitutes < best.substitutes)) best = state;
    }
    if (best) return { steps: toSteps(best.path), shortest: true };
    const next = new Map();
    for (const state of level.values()) {
      for (const key of keys) {
        if (state.path.includes(key)) continue;
        const service = graph.services.get(key);
        const uses = coverNeeds(service, state.documents);
        if (!uses) continue;
        const path = [...state.path, key];
        const id = [...path].sort().join(" ");
        const substitutes = state.substitutes + uses.filter((use) => use.substitute).length;
        if (next.has(id) && next.get(id).substitutes <= substitutes) continue;
        next.set(id, { path, documents: new Set([...state.documents, ...service.issues]), substitutes });
      }
    }
    level = next;
  }
  throw new Error("A reachable goal has no plan."); // Not possible: reachableOrder reaches it.
}

/** Services that can never start from here, and what each one still lacks. */
function listStuck(graph, reachable) {
  const stuck = [];
  for (const service of graph.services.values()) {
    if (reachable.order.includes(service.key)) continue;
    const lacks = service.needs
      .filter((need) => !reachable.documents.has(need.document)
        && !(need.accepts_instead || []).some((option) => reachable.documents.has(option.document)))
      .map((need) => ({
        document: need.document,
        acceptsInstead: (need.accepts_instead || []).map((option) => option.document),
      }));
    stuck.push({ service: service.key, lacks });
  }
  return stuck;
}

/**
 * Find the smallest sets of documents, from outside these organizations, that would make
 * the goals reachable. Tries one document, then two, then three, and stops at the first
 * size that works.
 */
function findUnlocks(graph, have, goals) {
  const outside = listOutsideDocuments(graph).filter((id) => !have.has(id));
  const works = (extra) => {
    const { documents } = reachableFrom(graph, new Set([...have, ...extra]));
    return goals.every((goal) => documents.has(goal));
  };
  for (let size = 1; size <= Math.min(3, outside.length); size += 1) {
    const found = combinations(outside, size).filter(works);
    if (found.length) return found;
  }
  return [];
}

/** Documents that some service takes but none of these organizations issues. */
export function listOutsideDocuments(graph) {
  const outside = new Set();
  for (const service of graph.services.values()) {
    for (const need of service.needs) {
      for (const id of [need.document, ...(need.accepts_instead || []).map((option) => option.document)]) {
        if (!graph.issuers.has(id)) outside.add(id);
      }
    }
  }
  return [...outside];
}

function combinations(items, size) {
  if (size === 0) return [[]];
  return items.flatMap((item, index) => combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest]));
}
