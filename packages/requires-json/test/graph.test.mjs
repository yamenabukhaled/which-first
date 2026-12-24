// Tests the engine on small invented files, so nothing here depends on the demo's offices.
import assert from "node:assert/strict";
import test from "node:test";
import { buildGraph, findBreaks, findLoops, listEdges, listPromises, makePlan, MAX_LOOPS } from "../lib/graph.js";
import { validateRequires } from "../lib/validate.js";

/** Make a one-service office. needs: {document: [substitutes]}. */
function office(id, needs, issues) {
  const file = {
    requires_version: 1,
    organization: { id, name: id },
    documents: {},
    services: [{
      id: "go",
      name: `${id} go`,
      needs: Object.entries(needs).map(([document, options]) => ({ document, accepts_instead: options.map((option) => ({ document: option })) })),
      issues,
    }],
  };
  for (const name of [...Object.keys(needs), ...Object.values(needs).flat(), ...issues]) file.documents[name] = name;
  assert.deepEqual(validateRequires(file), []);
  return file;
}
const order = (plan) => plan.steps.map((step) => step.service);

test("no loop: a chain comes out in dependency order, whatever the file order", () => {
  const graph = buildGraph([office("c", { y: [] }, ["z"]), office("b", { x: [] }, ["y"]), office("a", {}, ["x"])]);
  assert.deepEqual(findLoops(graph), []);
  assert.deepEqual(order(makePlan(graph, [], ["z"])), ["a/go", "b/go", "c/go"]);
});

test("a two-office loop with no substitute stays blocked and has no breaks", () => {
  const graph = buildGraph([office("a", { y: [] }, ["x"]), office("b", { x: [] }, ["y"])]);
  const loops = findLoops(graph);
  assert.equal(loops.length, 1);
  assert.deepEqual(findBreaks(graph, loops[0]), []);
  const plan = makePlan(graph, [], ["x", "y"]);
  assert.equal(plan.status, "blocked");
  assert.deepEqual(plan.unlocks, []);
  assert.deepEqual(plan.stuck.map((entry) => entry.service), ["a/go", "b/go"]);
});

test("a service that needs what it issues is a loop of one", () => {
  const loops = findLoops(buildGraph([office("a", { x: [] }, ["x"])]));
  assert.deepEqual(loops, [[{ from: "a/go", to: "a/go", document: "x" }]]);
});

test("two loops that share an office are both found, once each", () => {
  const graph = buildGraph([office("hub", { x: [], y: [] }, ["h"]), office("p", { h: [] }, ["x"]), office("q", { h: [] }, ["y"])]);
  assert.equal(findLoops(graph).length, 2);
});

test("breaking one of two loops is not enough, and unlocks finds the pair", () => {
  const graph = buildGraph([office("hub", { x: ["s"], y: ["t"] }, ["h"]), office("p", { h: [] }, ["x"]), office("q", { h: [] }, ["y"])]);
  assert.equal(makePlan(graph, ["s"], ["h"]).status, "blocked");
  assert.deepEqual(makePlan(graph, [], ["h"]).unlocks, [["s", "t"]]);
  assert.deepEqual(order(makePlan(graph, ["s", "t"], ["h", "x", "y"])), ["hub/go", "p/go", "q/go"]);
});

test("the shortest route wins and steps nobody needs are left out", () => {
  const graph = buildGraph([
    office("detour", { id: [] }, ["slip"]),
    office("extra", { id: [] }, ["unused"]),
    office("target", { pass: ["slip", "card"] }, ["goal"]),
  ]);
  assert.deepEqual(order(makePlan(graph, ["id"], ["goal"])), ["detour/go", "target/go"]);
  assert.deepEqual(order(makePlan(graph, ["id", "card"], ["goal"])), ["target/go"]);
});

test("the document asked for is preferred over a substitute", () => {
  const graph = buildGraph([office("a", { real: ["other"] }, ["x"])]);
  assert.equal(makePlan(graph, ["other", "real"], ["x"]).steps[0].uses[0].document, "real");
  assert.equal(makePlan(graph, ["other"], ["x"]).steps[0].uses[0].substitute, true);
});

test("a large graph still gets a valid order", () => {
  const files = Array.from({ length: 30 }, (_, i) => office(`o${i}`, i ? { [`d${i - 1}`]: [] } : {}, [`d${i}`])).reverse();
  const plan = makePlan(buildGraph(files), [], ["d29"]);
  assert.equal(plan.status, "clear");
  assert.equal(plan.shortest, false);
  assert.equal(plan.steps.length, 30);
});

test("above the exact limit, steps nobody needs are still left out", () => {
  const files = Array.from({ length: 40 }, (_, i) => office(`o${i}`, i % 10 ? { [`d${i - 1}`]: [] } : {}, [`d${i}`]));
  assert.deepEqual(order(makePlan(buildGraph(files), [], ["d23"])), ["o20/go", "o21/go", "o22/go", "o23/go"]);
});

test("the loop-finder agrees with trying every path, on 300 random graphs", () => {
  let seed = 7;
  const random = (below) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  for (let round = 0; round < 300; round += 1) {
    const size = 2 + random(4);
    const files = Array.from({ length: size }, (_, i) => {
      const needs = Array.from({ length: size }, (_, j) => j).filter(() => random(3) === 0);
      return office(`o${i}`, Object.fromEntries(needs.map((j) => [`d${j}`, []])), [`d${i}`]);
    });
    const graph = buildGraph(files);
    const edges = listEdges(graph);
    const names = [...graph.services.keys()];
    const expected = [];
    const walk = (start, path) => {
      for (const edge of edges.filter((item) => item.from === (path.at(-1)?.to ?? start))) {
        if (edge.to === start) expected.push([...path, edge]);
        else if (names.indexOf(edge.to) > names.indexOf(start) && !path.some((item) => item.to === edge.to)) walk(start, [...path, edge]);
      }
    };
    names.forEach((start) => walk(start, []));
    if (expected.length < MAX_LOOPS) assert.deepEqual(findLoops(graph), expected);
  }
});

test("a tangle of 25 offices behind one gate does not freeze", () => {
  const all = Array.from({ length: 25 }, (_, i) => i);
  const needs = (skip) => Object.fromEntries([["gate", []], ...all.filter((i) => i !== skip).map((i) => [`d${i}`, []])]);
  const { gate: _, ...inner } = needs(-1);
  const files = [office("start", { gate: [] }, ["start"]), office("gate", { start: [], ...inner }, ["gate"]), ...all.map((i) => office(`o${i}`, needs(i), [`d${i}`]))];
  const began = performance.now();
  assert.equal(findLoops(buildGraph(files)).length, MAX_LOOPS);
  assert.ok(performance.now() - began < 2000);
});

test("a substitute with a deadline is a promise, and the plan says which step keeps it", () => {
  const bank = office("bank", { bill: ["letter"] }, ["card"]);
  bank.services[0].needs[0].accepts_instead[0].owed_within_days = 90;
  assert.deepEqual(validateRequires(bank), []);
  const plan = makePlan(buildGraph([bank, office("power", { card: [] }, ["bill"])]), ["letter"], ["card", "bill"]);
  assert.deepEqual(listPromises(plan.steps), [{ service: "bank/go", step: 1, document: "bill", substitute: "letter", withinDays: 90, from: "power/go" }]);
  assert.deepEqual(listPromises(makePlan(buildGraph([bank]), ["bill"], ["card"]).steps), []);
  for (const days of [0, -1, 1.5, "30", 3651]) {
    bank.services[0].needs[0].accepts_instead[0].owed_within_days = days;
    assert.match(validateRequires(bank).join(), /owed_within_days: must be a whole number/);
  }
});

test("validation names each problem", () => {
  assert.deepEqual(validateRequires(null), ["The file must be a JSON object."]);
  const file = office("a", { x: ["y"] }, ["z"]);
  delete file.documents.y;
  file.services[0].issues.push("Bad Id");
  file.services[0].extra = 1;
  const errors = validateRequires(file).join("\n");
  assert.match(errors, /"y" has no name/);
  assert.match(errors, /issues\[1\]: must be an id/);
  assert.match(errors, /unknown field "extra"/);
});
