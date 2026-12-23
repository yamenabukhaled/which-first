// Tests the hub's picture and its presets. Run "npm run build" first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const DIST = new URL("../dist/local/which-first/", import.meta.url);
const { Planner } = await import(new URL("js/planner.js", DIST));
const { Checklist } = await import(new URL("js/checklist.js", DIST));
const { edgeKey, planScene } = await import(new URL("js/graph-scene.js", DIST));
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
      for (const edge of scene.edges) assert.ok(ids.indexOf(edge.from) < ids.indexOf(edge.to), "An arrow points back.");
      if (scene.loop) assert.ok(scene.broken.length && scene.broken.every((key) => scene.loop.edges.some((edge) => edgeKey(edge) === key)));
    }
  }
  assert.deepEqual([...seen].sort(), ["done", "loop", "path", "stuck"]);
});

test("finished offices stay in the order they were confirmed", () => {
  planner.receipts = [{ key: "harbour_lettings/reserve_home" }, { key: "brightgrid/start_service" }];
  const scene = hold(["photo_id", "job_offer_letter", "provisional_offer_letter", "utility_bill"]);
  planner.receipts = [];
  assert.deepEqual(offices(scene), ["Harbour Lettings", "BrightGrid Utilities", "Palm Bank", "Harbour Lettings"]);
  assert.deepEqual(scene.nodes.map((node) => node.badge), ["✓", "✓", "1", "2"]);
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
