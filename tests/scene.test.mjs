// Tests the hub's picture and its presets. Run "npm run build" first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const DIST = new URL("../dist/local/which-first/", import.meta.url);
const { Planner } = await import(new URL("js/planner.js", DIST));
const { Checklist } = await import(new URL("js/checklist.js", DIST));
const { edgeKey, planScene } = await import(new URL("js/graph-scene.js", DIST));
const { planText } = await import(new URL("js/plan-text.js", DIST));
const { checkText } = await import(new URL("js/requires-json/check-text.js", DIST));
const { GOALS, PARTNERS, PRESETS } = await import(new URL("site-config.js", DIST));
const example = JSON.stringify(await Promise.all(["palm-bank", "brightgrid", "harbour-lettings"].map(async (name) => JSON.parse(await readFile(new URL(`../${name}/requires.json`, DIST), "utf8")))));

const planner = new Planner(PARTNERS, GOALS, new Checklist({ getItem: () => null, setItem() {} }));
planner.useFiles(JSON.parse(example));
const hold = (documents) => {
  planner.checklist.change(planner.changeTo(documents));
  return planScene(planner);
};
const offices = (scene) => scene.nodes.map((node) => node.title);

test("the four presets: one deadlock, then a break at a different office each time", () => {
  const scenes = PRESETS.map((preset) => hold(preset.documents));
  assert.deepEqual(scenes.map((scene) => scene.title), [
    "Circular loop detected", "Loop broken at Palm Bank", "Loop broken at Harbour Lettings", "Loop broken at BrightGrid Utilities",
  ]);
  assert.deepEqual(scenes.map(offices), [
    ["Palm Bank", "Harbour Lettings", "BrightGrid Utilities"],
    ["Palm Bank", "Harbour Lettings", "BrightGrid Utilities"],
    ["Harbour Lettings", "BrightGrid Utilities", "Palm Bank"],
    ["Harbour Lettings", "BrightGrid Utilities", "Palm Bank", "Harbour Lettings"],
  ]);
  assert.deepEqual(scenes.map((scene) => scene.broken.length), [0, 1, 1, 1]);
  assert.match(scenes[0].detail, /^Still blocked: 3 offices/);
});

test("for every checklist the picture says what the planner says", () => {
  const all = [...planner.graph.documents.keys()];
  const seen = new Set();
  for (let mask = 0; mask < 2 ** all.length; mask += 1) {
    const scene = hold(all.filter((_, index) => mask & (2 ** index)));
    const plan = planner.plan();
    seen.add(scene.mode);
    assert.equal(scene.mode, { clear: "path", done: "done" }[plan.status] || scene.mode);
    assert.equal(plan.status === "blocked", ["loop", "stuck"].includes(scene.mode));
    const ids = scene.nodes.map((node) => node.id);
    assert.equal(new Set(ids).size, ids.length, "A node is drawn twice.");
    for (const edge of scene.edges) assert.ok(ids.includes(edge.from) && ids.includes(edge.to));
    if (scene.mode === "path") {
      const steps = scene.nodes.filter((node) => node.state !== "done");
      assert.deepEqual(steps.map((node) => node.id), plan.steps.map((step) => step.service));
      for (const edge of scene.edges) assert.equal(ids.indexOf(edge.from) < ids.indexOf(edge.to), !edge.promise, "Only an owed document travels back.");
      // Every exception this plan uses is paid back by a later step of the same plan.
      for (const promise of planner.promises()) assert.ok(steps.some((node) => node.id === promise.from), "Nobody gives the owed document.");
      if (scene.loop) assert.ok(scene.broken.length && scene.broken.every((key) => scene.loop.edges.some((edge) => edgeKey(edge) === key)));
    }
  }
  assert.deepEqual([...seen].sort(), ["done", "loop", "path", "stuck"]);
});

test("finished offices stay in the order they were confirmed", () => {
  planner.receipts = [{ key: "harbour_lettings/reserve_home", owed: [] }, { key: "brightgrid/start_service", owed: [] }];
  const scene = hold(["photo_id", "job_offer_letter", "provisional_offer_letter", "utility_bill"]);
  planner.receipts = [];
  assert.deepEqual(offices(scene), ["Harbour Lettings", "BrightGrid Utilities", "Palm Bank", "Harbour Lettings"]);
  assert.deepEqual(scene.nodes.map((node) => node.badge), ["✓", "✓", "3", "4"]);
});

test("a step keeps its number when an earlier one is confirmed", () => {
  hold(PRESETS[3].documents);
  const numbers = () => planner.describe().plan.steps.map((step) => [step.service_id, step.number]);
  const planned = numbers();
  while (planner.plan().steps.length) {
    assert.deepEqual(numbers(), planned.slice(-planner.plan().steps.length));
    assert.deepEqual(planScene(planner).nodes.filter((node) => node.state !== "done").map((node) => Number(node.badge)), numbers().map(([, number]) => number));
    const [step] = planner.plan().steps;
    planner.addReceipt(step.service, step.uses, `REF-${step.service.length}`);
    if (planner.plan().steps.length === 3) assert.match(planText(planner), /1\. Harbour Lettings: Reserve a home \(done\)[^]*2\. BrightGrid Utilities[^]*within 30 days of step 2\./);
  }
  planner.forgetReceipts();
});

test("an exception leaves a promise until the office gets the document", () => {
  hold(PRESETS[1].documents);
  const planned = planScene(planner).edges.filter((edge) => edge.promise);
  assert.deepEqual(planned.map(({ from, to, label }) => [from, to, label]), [["brightgrid/start_service", "palm_bank/open_account", "Owed within 90 days"]]);
  const day = new Date(2026, 11, 24, 23, 30);
  for (let step = planner.plan().steps[0]; step; [step] = planner.plan().steps) planner.addReceipt(step.service, step.uses, `REF-${step.service.length}`, day);
  const scene = planScene(planner);
  assert.equal(scene.mode, "owed");
  assert.match(scene.detail, /Palm Bank still needs your Utility bill by 24 Mar 2027\./);
  assert.match(planText(planner), /Bring the Utility bill to Palm Bank by 24 Mar 2027/);
  const [promise] = planner.promises();
  assert.deepEqual(promise.ready, ["photo_id", "utility_bill"]);
  assert.equal(planner.describe().still_owed.length, 1);
  planner.completeReceipt(promise.reference);
  assert.deepEqual(planner.promises(), []);
  assert.equal(planScene(planner).mode, "done");
  planner.forgetReceipts();
});

test("a confirmation the assistant reports is checked first", () => {
  hold(PRESETS[1].documents);
  const report = (service_id, reference) => planner.checkChange({ add: [], confirmed: { service_id, reference } });
  const hear = (organization, serviceId, documents, reference) => planner.hear({ organization, serviceId, documents, reference });
  assert.match(report("open_account", "PB-7QK2MX").reason, /did not confirm PB-7QK2MX in this chat/); // Only typed.
  hear("palm_bank", "open_account", PRESETS[1].documents, "PB-7QK2MX");
  assert.equal(report("open_account", "PB-7QK2MX").ok, true);
  assert.equal(report("start_service", "PB-7QK2MX").ok, false); // Another office's reference.
  hear("brightgrid", "start_service", ["photo_id"], "BG-7QK2MX");
  assert.match(report("open_shop", "PB-7QK2MX").reason, /no service|No office/i);
  assert.match(report("open_account", "it went fine").reason, /exactly/);
  assert.match(report("start_service", "BG-7QK2MX").reason, /cannot have been confirmed/);
});

test("a deadline counts from the day the office confirmed, not from the checklist update", () => {
  hold(PRESETS[1].documents);
  const confirmed = new Date(2026, 11, 24, 23, 59);
  planner.hear({ organization: "palm_bank", serviceId: "open_account", documents: PRESETS[1].documents, reference: "PB-7QK2MX" }, confirmed);
  const { key, uses, reference, at } = planner.checkReport({ service_id: "open_account", reference: "PB-7QK2MX" });
  planner.addReceipt(key, uses, reference, at);
  const [promise] = planner.promises();
  assert.deepEqual([promise.on, promise.due], ["2026-12-24", "2027-03-24"]);
  planner.forgetReceipts();
});

test("the plan as text has every step, in order", () => {
  hold(PRESETS[3].documents);
  const text = planText(planner);
  assert.match(text, /1\. Harbour Lettings: Reserve a home[^]*2\. BrightGrid Utilities[^]*3\. Palm Bank[^]*4\. Harbour Lettings: Sign the lease/);
  assert.match(text, /Bring the Signed tenancy agreement to BrightGrid Utilities within 30 days of step 2\./);
});

test("switching to a preset replaces every tick, and knows when it is active", () => {
  hold(["photo_id", "utility_bill"]);
  hold(PRESETS[1].documents);
  assert.deepEqual([...planner.checklist.held].sort(), [...PRESETS[1].documents].sort());
  assert.deepEqual(PRESETS.map((preset) => planner.holdsExactly(preset.documents)), [false, true, false, false]);
});

test("the three partners' files are valid and has the one loop", () => {
  const { problem, files, loops } = checkText(example);
  assert.equal(problem, "");
  assert.ok(files.length === 3 && files.every((file) => !file.errors.length));
  assert.equal(loops.length, 1);
});
