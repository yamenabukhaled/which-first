// Tests the words of the hub's validator page..
import assert from "node:assert/strict";
import test from "node:test";
import { validateRequires } from "../packages/requires-json/lib/validate.js";
import { BROKEN_EXAMPLE, filesProblem, joinFiles, readError, requiresAddress, TEMPLATE } from "../sites/which-first/js/validator-text.js";

test("the template people copy is valid", () => {
  assert.deepEqual(validateRequires(JSON.parse(TEMPLATE)), []);
});

test("the broken example is readable JSON with one error for each mistake", () => {
  const fields = validateRequires(JSON.parse(BROKEN_EXAMPLE)).map((message) => readError(message).field);
  assert.deepEqual(fields.sort(), [
    "services[0].issues",
    "services[0].needs[0].document",
    "services[0].needs[1].accept_instead",
    "services[0].needs[2].document",
  ]);
});

test("a message is split into the field's path and a reason", () => {
  assert.deepEqual(readError("requires_version: must be 1."), { field: "requires_version", reason: "Must be 1." });
  assert.equal(readError('file: unknown field "fees: all".').field, "fees: all");
  assert.equal(readError("The file must be a JSON object.").field, "file");
});

test("one opened file stays as it is, and several become one list", () => {
  assert.equal(joinFiles([{ name: "a.json", text: "{ broken" }]), "{ broken");
  const files = [{ name: "a.json", text: "{\"a\": 1}" }, { name: "b.json", text: "[{\"b\": 2}, {\"c\": 3}]" }];
  assert.deepEqual(JSON.parse(joinFiles(files)), [{ a: 1 }, { b: 2 }, { c: 3 }]);
  assert.throws(() => joinFiles([...files, { name: "bad.json", text: "{" }]), /bad\.json is not valid JSON/);
});

test("files of the wrong kind or size are named and refused", () => {
  assert.equal(filesProblem([{ name: "A.JSON", size: 900 }]), "");
  assert.match(filesProblem([{ name: "a.json", size: 9 }, { name: "photo.png", size: 9 }]), /photo\.png is not/);
  assert.match(filesProblem([{ name: "a.json", size: 2e6 }]), /too large/);
});

test("a typed address becomes the address of a file", () => {
  assert.equal(requiresAddress(" example.com "), "https://example.com/requires.json");
  assert.equal(requiresAddress("localhost:8081"), "http://localhost:8081/requires.json");
  assert.equal(requiresAddress("https://example.com/a/b.json"), "https://example.com/a/b.json");
  assert.throws(() => requiresAddress("file:///secret"), /https/);
  assert.throws(() => requiresAddress(""), /web address/);
});
