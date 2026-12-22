// Tests the built local sites in dist/local: hub planner, partner desk and published files.
// Run "npm run build" first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const DIST = new URL("../dist/local/", import.meta.url);
const readText = (file) => readFile(new URL(file, DIST), "utf8");
const readJson = async (file) => JSON.parse(await readText(file));
const origins = JSON.parse(await readFile(new URL("../sites.config.json", import.meta.url), "utf8")).local;
const PARTNERS = ["palm-bank", "brightgrid", "harbour-lettings"];

const { Planner } = await import(new URL("which-first/js/planner.js", DIST));
const { Checklist } = await import(new URL("which-first/js/checklist.js", DIST));
const hubConfig = await import(new URL("which-first/site-config.js", DIST));

function memoryStorage() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

async function planner(...held) {
  const checklist = new Checklist(memoryStorage());
  checklist.change({ add: held });
  const made = new Planner(hubConfig.PARTNERS, hubConfig.GOALS, checklist);
  made.useFiles(await Promise.all(PARTNERS.map((name) => readJson(`${name}/requires.json`))));
  return made;
}

test("the hub names every step, break and question in what the assistant reads", async () => {
  const state = (await planner("photo_id")).describe();
  assert.equal(state.plan.status, "blocked");
  assert.equal(state.loops.length, 1);
  for (const { question } of state.loops[0].question_for_each_office) {
    assert.ok(question.length <= 140, question);
    assert.match(question, /I hold: photo_id/);
  }
});

test("before the rules are loaded, the hub says so and refuses changes", () => {
  const empty = new Planner(hubConfig.PARTNERS, hubConfig.GOALS, new Checklist(memoryStorage()));
  assert.equal(empty.describe().rules_loaded, false);
  assert.equal(empty.checkChange({ add: ["photo_id"] }).ok, false);
});

test("the checklist refuses unknown ids and changes that do nothing", async () => {
  const made = await planner("photo_id");
  assert.match(made.checkChange({ add: ["passport"] }).reason, /Unknown/);
  assert.match(made.checkChange({ add: ["photo_id"] }).reason, /already/);
  assert.equal(made.checkChange({ remove: ["photo_id"] }).ok, true);
});

test("damaged saved data gives an empty checklist", () => {
  const storage = memoryStorage();
  storage.setItem("which-first.checklist.v1", "{broken");
  assert.equal(new Checklist(storage).held.size, 0);
});

test("each partner's desk accepts its substitutes and refuses what is missing", async () => {
  const cases = {
    "palm-bank": ["open_account", "temporary_stay_letter", "Utility bill (proof of address)"],
    brightgrid: ["start_service", "provisional_offer_letter", "Signed tenancy agreement"],
    "harbour-lettings": ["sign_lease", "guarantor_letter", "Bank account confirmation"],
  };
  for (const [name, [service, substitute, replaced]] of Object.entries(cases)) {
    const { ServiceDesk } = await import(new URL(`${name}/js/desk.js`, DIST));
    const desk = new ServiceDesk(await readJson(`${name}/requires.json`));
    const refused = desk.confirm(service, ["photo_id"]);
    assert.equal(refused.ok, false);
    assert.ok(refused.reason.includes(replaced));
    const done = desk.confirm(service, ["photo_id", substitute]);
    assert.equal(done.ok, true);
    assert.equal(done.uses[1].instead_of, replaced);
    assert.match(done.reference, /^[A-Z]{2}-[A-Z2-9]{6}$/);
  }
});

test("only the hub's exact origin may open a partner's confirmation window", async () => {
  for (const name of PARTNERS) {
    const { CONFIRM_CALLERS } = await import(new URL(`${name}/site-config.js`, DIST));
    assert.deepEqual(CONFIRM_CALLERS, [origins["which-first"]]);
  }
});

test("published files have CORS, and pages do not block the bridge from being framed", async () => {
  for (const name of Object.keys(origins)) {
    const manifest = await readJson(`${name}/agent-manifest.json`);
    const headers = await readText(`${name}/_headers`);
    const open = ["agent-manifest.json", manifest.networks[0].hocon.slice(2), "links.json"];
    if (name !== "which-first") open.push("requires.json");
    for (const file of open) assert.ok(headers.includes(`/${file}\n  Access-Control-Allow-Origin: *`), `${name}: ${file}`);
    assert.doesNotMatch(headers, /X-Frame-Options|frame-ancestors/i);
    assert.equal(manifest.peer_policy.mode, "closed");
  }
});

test("the hub's network calls all three partners, and only its exception desk does", async () => {
  const { tools } = await readJson("which-first/which_first.network.json");
  const urls = PARTNERS.map((name) => origins[name]);
  const callers = tools.filter((agent) => (agent.tools || []).some((tool) => /^http/.test(tool)));
  assert.deepEqual(callers.map((agent) => agent.name), ["exception_desk"]);
  assert.deepEqual(callers[0].tools.filter((tool) => /^http/.test(tool)).map((tool) => new URL(tool).origin), urls);
  assert.deepEqual((await readJson("which-first/agent-manifest.json")).allowed_peers, urls);
});
