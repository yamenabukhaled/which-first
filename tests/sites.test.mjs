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

test("a partner completes an earlier confirmation only with the document that was owed", async () => {
  const { ServiceDesk } = await import(new URL("palm-bank/js/desk.js", DIST));
  const desk = new ServiceDesk(await readJson("palm-bank/requires.json"));
  const first = desk.confirm("open_account", ["photo_id", "temporary_stay_letter"]);
  assert.deepEqual(first.still_owed.map((item) => [item.document, item.within_days]), [["utility_bill", 90]]);
  assert.match(first.uses[1].exception_notes, /names you and the address\. Bring the Utility bill within 90 days\.$/);
  assert.equal(desk.confirm("open_account", ["photo_id", "temporary_stay_letter"], first.reference).ok, false);
  const second = desk.confirm("open_account", ["photo_id", "utility_bill"], first.reference);
  assert.equal(second.ok && second.completes, first.reference);
  assert.deepEqual(second.still_owed, []);
});

test("pages never wait for another site's fonts, and every preloaded module exists", async () => {
  for (const page of [...Object.keys(origins).map((name) => `${name}/index.html`), "which-first/validator.html"]) {
    const html = await readText(page);
    assert.doesNotMatch(html, /rel="stylesheet" href="https:/);
    const modules = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(([, file]) => file);
    assert.ok(modules.length > 3, page);
    for (const file of modules) await readText(`${page.split("/")[0]}/${file}`);
  }
});

test("each site has its own 404 page, whose links work at any address", async () => {
  for (const name of Object.keys(origins)) {
    const html = await readText(`${name}/404.html`);
    assert.match(html, /<base href="\/">/);
    assert.doesNotMatch(html, /@@|rel="stylesheet" href="https:/);
    const files = [...html.matchAll(/(?:src|href)="([\w/.-]+\.(?:js|css|svg))"/g)].map(([, file]) => file);
    assert.ok(files.length >= 4, name);
    for (const file of files) await readText(`${name}/${file}`);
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
    const open = ["agent-manifest.json", ...manifest.networks.map((network) => network.hocon.slice(2)), "links.json"];
    if (name !== "which-first") open.push("requires.json");
    for (const file of open) assert.ok(headers.includes(`/${file}\n  Access-Control-Allow-Origin: *`), `${name}: ${file}`);
    assert.doesNotMatch(headers, /X-Frame-Options|frame-ancestors/i);
    assert.equal(manifest.peer_policy.mode, "closed");
  }
});

test("the hub's network calls all three partners, and only its exception desk does", async () => {
  const { tools } = await readJson("which-first/which_first_page.network.json");
  const urls = PARTNERS.map((name) => origins[name]);
  const callers = tools.filter((agent) => (agent.tools || []).some((tool) => /^http/.test(tool)));
  assert.deepEqual(callers.map((agent) => agent.name), ["exception_desk"]);
  assert.deepEqual(callers[0].tools.filter((tool) => /^http/.test(tool)).map((tool) => new URL(tool).origin), urls);
  assert.deepEqual((await readJson("which-first/agent-manifest.json")).allowed_peers, urls);
});

test("the network other sites call has the loop-finder as its only tool, and no office's address", async () => {
  const manifest = await readJson("which-first/agent-manifest.json");
  assert.deepEqual(manifest.networks.map((network) => network.name), ["which_first_page", "which_first"]);
  const network = await readJson("which-first/which_first.network.json");
  // The build adds one entry that is the tool itself. Everything else is an agent.
  assert.deepEqual(network.tools.map(({ name, tools, toolbox }) => [name, tools || toolbox]), [["loop_guide", ["website_find_loops"]], ["website_find_loops", "website_find_loops"]]);
  const published = JSON.stringify(network);
  for (const name of PARTNERS) assert.ok(!published.includes(origins[name]), name);
});

test("a what-if plan answers for other documents, offices and goals, and changes nothing", async () => {
  const made = await planner("photo_id");
  const lease = ["signed_tenancy_agreement"];
  const stuck = made.tryPlan({ documents: [], avoid: ["BrightGrid Utilities"], goals: lease });
  assert.equal(stuck.plan.status, "blocked");
  const sets = stuck.plan.any_one_of_these_sets_would_unblock.map((set) => set.map(({ id }) => id));
  assert.ok(sets.length && sets.every((set) => set.length === 2 && set.includes("photo_id")));
  const open = made.tryPlan({ documents: ["photo_id", "temporary_stay_letter"], avoid: ["BrightGrid Utilities"], goals: lease });
  assert.deepEqual(open.plan.steps.map((step) => step.service_id), ["open_account", "sign_lease"]);
  assert.match(made.tryPlan({ documents: ["library_card"] }).reason, /Unknown/);
  assert.match(made.tryPlan({ avoid: ["City Bank"] }).reason, /Palm Bank/);
  assert.deepEqual(made.held(), ["photo_id"]);
});

test("the page tells a document an office confirmed here from one on the visitor's word", async () => {
  const made = await planner("photo_id", "temporary_stay_letter", "signed_tenancy_agreement");
  const note = (id) => made.describe().documents.find((document) => document.id === id).note;
  assert.match(note("signed_tenancy_agreement"), /visitor says so/);
  assert.equal(note("photo_id"), undefined); // No office here gives one.
  made.addReceipt("palm_bank/open_account", [], "PB-7QK2MX");
  assert.equal(note("iban_letter"), undefined);
  assert.deepEqual(made.onWord(["utility_bill", "iban_letter"]), ["utility_bill"]);
});

test("the page hears a confirmation only from a partner's own answer", async () => {
  const { hearConfirmations } = await import(new URL("which-first/js/confirmations.js", DIST));
  const heard = [];
  let answer;
  const actions = { execute: async () => answer };
  hearConfirmations(actions, hubConfig.PARTNERS, (confirmation) => heard.push(confirmation));
  const run = async (base, name, receipt) => {
    answer = receipt && [receipt];
    assert.equal(await actions.execute([{ entry: { base, name }, args: { service_id: "open_account", documents: ["photo_id"] } }]), answer);
  };
  const done = { status: "succeeded", result: { ok: true, reference: "PB-7QK2MX" } };
  await run(origins["which-first"], "confirm_service", done);
  await run(origins["palm-bank"], "check_documents", done);
  await run(origins["palm-bank"], "confirm_service", { status: "succeeded", result: { ok: false, reason: "Cancelled." } });
  await run(origins["palm-bank"], "confirm_service", { status: "unknown", error: "Closed." });
  await run(origins["palm-bank"], "confirm_service", null);
  assert.deepEqual(heard, []);
  await run(origins["palm-bank"], "confirm_service", done);
  assert.deepEqual(heard, [{ organization: "palm_bank", serviceId: "open_account", documents: ["photo_id"], reference: "PB-7QK2MX" }]);
});
