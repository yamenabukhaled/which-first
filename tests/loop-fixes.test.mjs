// Tests the validator's one-click fixes on the built files. Run "npm run build" first.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const HUB = new URL("../dist/local/which-first/", import.meta.url);
const { findFixes, fixedScene } = await import(new URL("js/loop-fixes.js", HUB));
const { checkText } = await import(new URL("js/requires-json/check-text.js", HUB));
const FILES = await Promise.all(["palm-bank", "brightgrid", "harbour-lettings"].map(async (name) => JSON.parse(await readFile(new URL(`../${name}/requires.json`, HUB), "utf8"))));
const check = (files) => checkText(JSON.stringify(files));

test("each of the three offices could remove the loop alone, and the changed files are valid", () => {
  const { loops } = check(FILES);
  const before = structuredClone(FILES);
  const fixes = findFixes(FILES, loops[0], loops.length);
  assert.deepEqual(fixes.map((fix) => fix.office.organization.id).sort(), ["brightgrid", "harbour_lettings", "palm_bank"]);
  assert.deepEqual(FILES, before, "The original files were changed.");
  for (const fix of fixes) {
    const result = check(fix.files);
    assert.equal(result.loops.length, 0);
    assert.ok(result.files.every((file) => !file.errors.length));
  }
});

test("a fix keeps every accepted document and every condition", () => {
  const { loops } = check(FILES);
  const fix = findFixes(FILES, loops[0], 1).find((item) => item.service === "palm_bank/open_account");
  const [service] = fix.office.services;
  assert.deepEqual(service.needs[1], { document: "temporary_stay_letter", accepts_instead: [{ document: "utility_bill" }] });
  assert.match(service.exception_notes, /starter account.*Temporary stay letter: A letter from your host.*Bring the Utility bill within 90 days/);
  assert.equal(fix.field, "services[0].needs[1].document");
});

test("the picture starts at the changed office and has no arrow back to it", () => {
  const { graph, loops } = check(FILES);
  for (const fix of findFixes(FILES, loops[0], 1)) {
    const scene = fixedScene(graph, loops[0].edges, fix);
    const place = new Map(scene.nodes.map((node, index) => [node.id, index]));
    assert.equal(scene.nodes[0].id, fix.service);
    assert.equal(scene.edges.length, 2);
    assert.equal(scene.broken.length, 1);
    assert.ok(scene.edges.every((edge) => place.get(edge.to) - place.get(edge.from) === 1));
  }
});

test("a swap that only makes another loop, or that no office allows, is not offered", () => {
  const office = (id, needs, issues) => ({
    requires_version: 1,
    organization: { id, name: id.toUpperCase() },
    documents: { x: "X", y: "Y", z: "Z" },
    services: [{ id: "go", name: "Go", needs, issues }],
  });
  const loop = (files) => findFixes(files, check(files).loops[0], check(files).loops.length);
  assert.deepEqual(loop([office("a", [{ document: "y" }], ["x"]), office("b", [{ document: "x" }], ["y"])]), []);
  // B issues Z as well as Y, so asking for Z first helps nobody.
  assert.deepEqual(loop([office("a", [{ document: "y", accepts_instead: [{ document: "z" }] }], ["x"]), office("b", [{ document: "x" }], ["y", "z"])]), []);
});
