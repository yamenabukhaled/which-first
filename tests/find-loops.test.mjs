// Tests the loop-finder that other websites call: js/find-loops.js, and what the bridge shares.
// Run "npm run build" first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ActionRegistry, cloneData, validateData } from "../vendor/agentify-website/runtime/actions.js";

const HUB = new URL("../dist/local/which-first/", import.meta.url);
const { answerLoops, LIMITS } = await import(new URL("js/find-loops.js", HUB));
const { registerActions } = await import(new URL("bridge/bridge-actions.js", HUB));

const registry = new ActionRegistry();
registerActions({ register: (definition) => registry.register({ base: "https://hub.example", network: "which_first" }, definition) });
const shared = [...registry.entries.values()];

/** Ask the way the bridge does: with its checks of the arguments and of the answer's size. */
function ask(question) {
  validateData(shared[0].inputSchema, cloneData(question));
  return cloneData(shared[0].execute(cloneData(question)));
}

const service = (office, name, needs, gives) => ({ office, name, needs: needs.map((need) => (typeof need === "string" ? { document: need } : need)), gives: [gives] });
const MARKET = service("Night Market", "Rent a pitch", ["Insurance certificate"], "Pitch number");
const INSURER = service("Stall Insurance", "Insure a stall", ["Kitchen pass", "Photo ID"], "Insurance certificate");
const INSPECTOR = service("Clean Plate", "Inspect a kitchen", ["Pitch number"], "Kitchen pass");
const CONTRACT = { document: "Shared kitchen contract", condition: "It must name you.", owed_within_days: 30 };
const KIND_INSPECTOR = { ...INSPECTOR, needs: [{ document: "Pitch number", accepts_instead: [CONTRACT] }] };

const names = (list) => list.map(({ name }) => name);
const order = (answer) => answer.plan.steps.map(({ office }) => office);
const file = (id, needs, issues) => ({
  requires_version: 1,
  organization: { id, name: `Office ${id}` },
  documents: Object.fromEntries([...needs, ...issues].map((document) => [document, `The ${document}`])),
  services: [{ id: "go", name: "Go", needs: needs.map((document) => ({ document })), issues }],
});

test("the bridge shares one read with every site, and nothing else", () => {
  assert.deepEqual(shared.map(({ name, effect, availability, callerOrigins }) => ({ name, effect, availability, callerOrigins })), [
    { name: "find_loops", effect: "read", availability: "bridge", callerOrigins: ["*"] },
  ]);
});

test("the code the bridge runs cannot reach the page, its storage or the network", async () => {
  const seen = new Set();
  const follow = async (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const code = (await readFile(url, "utf8")).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
    assert.doesNotMatch(code, /\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|document\.(cookie|querySelector|body)|import\()/, url.href);
    for (const [, target] of code.matchAll(/^import [^;]*?from "(\.[^"]+)";/gm)) await follow(new URL(target, url));
  };
  await follow(new URL("bridge/bridge-actions.js", HUB));
  assert.ok(seen.size > 5);
  for (const file of ["app.js", "js/planner.js", "js/partners.js", "js/checklist.js", "js/validator-page.js"]) assert.ok(!seen.has(new URL(file, HUB).href), file);
});

test("the examples for builders are the same in the README and on the page, and they work", async () => {
  const text = async (url) => (await readFile(new URL(url, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const readme = await text("../README.md");
  const page = (await text("../dist/local/which-first/validator.html")).replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  const live = JSON.parse(await text("../sites.config.json")).production["which-first"];
  const examples = {};
  for (const name of ["ask-which-first.js", "on-click.js", "agent-lines.txt"]) {
    examples[name] = (await text(`../sites/which-first/examples/${name}`)).trim();
    assert.ok(readme.includes(examples[name]), `README: ${name}`);
    assert.ok(page.includes(examples[name]), `validator.html: ${name}`);
  }
  assert.ok(examples["ask-which-first.js"].includes(`hub = "${live}"`));
  assert.ok(examples["agent-lines.txt"].includes(`"${live}/which_first"`));
  // Press the example's button, with our own answer in place of the bridge's.
  const spots = { "#find-loops": { addEventListener: (type, press) => { spots.press = press; } }, "#answer": {} };
  new Function("document", "askWhichFirst", examples["on-click.js"].replace(/^import .*$/m, ""))({ querySelector: (id) => spots[id] }, async (question) => ask(question));
  await spots.press();
  assert.match(spots["#answer"].textContent, /^1 loop between these 2 offices\..*Passport/);
});

test("a loop with no way out: every arrow by name, and nothing can be done", () => {
  const answer = ask({ services: [MARKET, INSURER, INSPECTOR] });
  assert.equal(answer.ok, true);
  assert.equal(answer.loop_count, 1);
  assert.deepEqual(answer.loops[0].in_words, [
    "Night Market asks for Insurance certificate, which comes from Stall Insurance",
    "Stall Insurance asks for Kitchen pass, which comes from Clean Plate",
    "Clean Plate asks for Pitch number, which comes from Night Market",
  ]);
  assert.deepEqual(answer.loops[0].steps[0].asks_for, { id: "insurance_certificate", name: "Insurance certificate" });
  assert.deepEqual(answer.loops[0].ways_out, []);
  assert.equal(answer.plan.status, "blocked");
  assert.deepEqual(answer.plan.any_one_of_these_sets_would_unblock, []);
  assert.deepEqual(names(answer.documents_no_office_here_gives), ["Photo ID"]);
  assert.equal(answer.summary, "1 loop between these 3 offices. No office in it accepts anything that opens it. Out of reach for now: Pitch number, Insurance certificate and Kitchen pass. No office here gives Photo ID. If one of them does, under another name, a loop may be hidden.");
});

test("a loop with a way out: who accepts what, on which condition, and the order it gives", () => {
  const services = [MARKET, INSURER, KIND_INSPECTOR];
  const [way] = ask({ services }).loops[0].ways_out;
  assert.deepEqual([way.office, way.accepts.name, way.instead_of.name], ["Clean Plate", "Shared kitchen contract", "Pitch number"]);
  assert.equal(way.condition, "It must name you. Bring the Pitch number within 30 days.");
  assert.match(ask({ services }).summary, /It can open at Clean Plate, which accepts Shared kitchen contract instead of Pitch number\./);
  assert.equal(way.visitor, undefined, "Nobody said what this visitor has.");

  const stuck = ask({ services, held: ["Photo ID"] });
  assert.equal(stuck.loops[0].ways_out[0].visitor, "does not have it");
  assert.deepEqual(stuck.plan.any_one_of_these_sets_would_unblock.map(names), [["Shared kitchen contract"]]);

  // Names and ids both work, in any case.
  const free = ask({ services, held: ["photo id", "shared_kitchen_contract"] });
  assert.equal(free.loops[0].ways_out[0].visitor, "has it");
  assert.deepEqual(order(free), ["Clean Plate", "Stall Insurance", "Night Market"]);
  assert.deepEqual(free.plan.still_owed_afterwards, [{ id: "pitch_number", name: "Pitch number", to: "Clean Plate", within_days: 30, counted_from_step: 1 }]);
  assert.deepEqual(order(ask({ services, held: ["Photo ID", CONTRACT.document], goals: ["Kitchen pass"] })), ["Clean Plate"]);
});

test("a substitute that only leads back into the loop is not called a way out", () => {
  const inspector = { ...INSPECTOR, needs: [{ document: "Pitch number", accepts_instead: [{ document: "Insurance certificate" }] }] };
  const [loop] = ask({ services: [MARKET, INSURER, inspector] }).loops;
  assert.deepEqual(loop.ways_out, []);
  assert.equal(loop.accepted_but_leads_into_a_loop[0].accepts.name, "Insurance certificate");
});

test("no loop: an order, what it assumes, and the documents that could hide a loop", () => {
  const answer = ask({ services: [MARKET, INSURER, { ...INSPECTOR, needs: [{ document: "Stall number" }] }] });
  assert.equal(answer.loop_count, 0);
  assert.equal(answer.plan.status, "clear");
  assert.deepEqual(order(answer), ["Clean Plate", "Stall Insurance", "Night Market"]);
  assert.deepEqual(names(answer.plan.assumes_people_already_have), ["Photo ID", "Stall number"]);
  assert.match(answer.summary, /^No loop found .* This order works: Clean Plate, then Stall Insurance, then Night Market\. No office here gives .* a loop may be hidden\.$/);
  // "Room contract" and "Housing contract": the validator's own question about names.
  const pair = ask({ services: [service("Housing", "Move in", ["Bank account"], "Housing contract"), service("Bank", "Open", ["Room contract"], "Bank account")] });
  assert.equal(pair.loop_count, 0);
  assert.deepEqual(pair.maybe_the_same_document.map((item) => [item.no_office_gives.name, item.but_an_office_gives.name]), [["Room contract", "Housing contract"]]);
});

test("requires.json texts work too, alone, as one list, and together with described offices", () => {
  const [a, b] = [file("a", ["y"], ["x"]), file("b", ["x"], ["y"])];
  assert.equal(ask({ files: [JSON.stringify(a), JSON.stringify(b)] }).loop_count, 1);
  assert.equal(ask({ files: [JSON.stringify([a, b])] }).loop_count, 1);
  const mixed = ask({ files: [JSON.stringify(a)], services: [service("Library", "Join", ["The x"], "The y")] });
  assert.deepEqual(mixed.loops[0].in_words, ["Office a asks for The y, which comes from Library", "Library asks for The x, which comes from Office a"]);
});

test("bad input gets a reason that says what to change", () => {
  const good = JSON.stringify(file("a", ["y"], ["x"]));
  const cases = [
    [{}, /Send services, or files/],
    [{ files: ["{oops"] }, /files\[0\] is not valid JSON/],
    [{ files: [good, '{"requires_version": 2}'] }, /Office 2 in files is not a valid requires\.json\. requires_version: must be 1\./],
    [{ files: ["https://office.example/requires.json"] }, /is an address\. This tool never opens one/],
    [{ files: [good, good] }, /Two files define a\/go/],
    [{ files: [good], services: [service("office A", "Join", [], "Card")] }, /in both files and services/],
    [{ services: [service(" ", "Join", [], "Card")] }, /needs a name/],
    [{ services: [MARKET], goals: ["Passport"] }, /No office here mentions Passport/],
  ];
  for (const [question, reason] of cases) {
    const answer = ask(question);
    assert.equal(answer.ok, false);
    assert.match(answer.reason, reason);
    assert.ok(answer.reason.length < 1500);
  }
  assert.deepEqual(ask({ services: [MARKET], held: ["Passport"] }).held_but_no_office_mentions, ["Passport"]);
  // A wrong shape never reaches our code: the runtime names the field, and the call fails.
  assert.throws(() => ask({ services: [{ office: "A", name: "B", needs: [] }] }), /Missing arguments\.services\[0\]\.gives/);
});

test("oversized input is refused before any work, and the worst allowed input is quick", () => {
  const range = (count) => [...Array(count).keys()];
  const chain = (count) => range(count).map((n) => service(`Office ${n % 10}`, `Step ${n}`, [`D${n + 1}`], `D${n}`));
  assert.match(ask({ services: chain(LIMITS.services + 1) }).reason, /41 services, and the limit is 40/);
  assert.match(ask({ files: range(LIMITS.offices + 1).map((n) => JSON.stringify(file(`o${n}`, [], [`d${n}`]))) }).reason, /21 offices/);
  const wide = (count) => JSON.stringify(file("a", [], range(count).map((n) => `d${n}`)));
  assert.match(ask({ files: [wide(LIMITS.documents + 1)] }).reason, /101 documents/);
  assert.match(ask({ services: range(20).map((n) => service("A", `S${n}`, range(15).map((d) => `D${d}`), "X")) }).reason, /320 rules/);
  assert.throws(() => ask({ files: ["x".repeat(70000)] }), /64 KB/);

  // 39 services that open one after another, and a goal that lacks more than the search looks for.
  const slow = [...range(39).map((n) => service(`Office ${n % 10}`, `Step ${n}`, n === 38 ? [] : [`D${n + 1}`], `D${n}`)), service("Last", "End", range(15).map((n) => `Paper ${n}`), "Goal")];
  // And the most loops: everybody asks everybody.
  const tangled = range(20).map((n) => service(`Office ${n}`, "Go", range(6).map((k) => `D${(n + k + 1) % 20}`), `D${n}`));
  const started = performance.now();
  assert.equal(ask({ services: slow, held: [] }).plan.status, "blocked");
  const many = ask({ services: tangled });
  assert.deepEqual([many.loop_count, many.loops.length], [200, 5]);
  assert.match(many.summary, /^At least 200 loops .* too many to check what opens them/);
  assert.ok(performance.now() - started < 3000, "The worst input is slow.");

  // Long names in a long loop: the answer stays under the runtime's limit, and says what it left out.
  const long = range(20).map((n) => {
    const office = file(`o${n}`, [`d${(n + 1) % 20}`], [`d${n}`]);
    for (const id of Object.keys(office.documents)) office.documents[id] = "x".repeat(480);
    return { ...office, organization: { id: `o${n}`, name: "n".repeat(450) + n } };
  });
  const cut = ask({ files: long.map((office) => JSON.stringify(office)) });
  assert.deepEqual([cut.loop_count, cut.loops.length], [1, 0]);
  assert.match(cut.summary, /This answer describes 0 of them/);
});
