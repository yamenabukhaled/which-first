// Tests what the validator page relies on: pasted text in, problems and loops out.
import assert from "node:assert/strict";
import test from "node:test";
import { checkText } from "../lib/check-text.js";

const office = (id, needs, issues) => ({
  requires_version: 1,
  organization: { id, name: `Office ${id}` },
  documents: { x: "X", y: "Y", s: "S" },
  services: [{ id: "go", name: "Go", needs, issues: [issues] }],
});
const a = office("a", [{ document: "y", accepts_instead: [{ document: "s" }] }], "x");
const b = office("b", [{ document: "x" }], "y");

test("one file or a list of files both work", () => {
  const one = checkText(JSON.stringify(a));
  assert.deepEqual([one.problem, one.files, one.loops], ["", [{ name: "Office a", errors: [] }], []]);
  assert.equal(checkText(JSON.stringify([a, b])).files.length, 2);
});

test("a loop comes back with its breaks", () => {
  const { loops } = checkText(JSON.stringify([a, b]));
  assert.equal(loops.length, 1);
  assert.deepEqual(loops[0].edges.map((edge) => edge.document), ["y", "x"]);
  assert.deepEqual(loops[0].breaks.map((item) => item.substitute), ["s"]);
});

test("bad text gives a message, never an exception", () => {
  for (const text of ["", "{", "[]", " ".repeat(200001)]) assert.ok(checkText(text).problem, JSON.stringify(text.slice(0, 5)));
  for (const text of ["null", "[null]", "3", "[[]]", '{"organization":{"name":7}}']) {
    const result = checkText(text);
    assert.equal(result.files[0].name, "File 1");
    assert.ok(result.files[0].errors.length);
    assert.equal(result.graph, null);
  }
  assert.match(checkText(JSON.stringify([a, a])).problem, /Two files define a\/go/);
});
