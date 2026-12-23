// Tests the form's side of a file, and what the validator says about mistakes.
// Run "npm run build" first.
import assert from "node:assert/strict";
import test from "node:test";

const JS = new URL("../dist/local/which-first/js/", import.meta.url);
const { addDocument, addService, newOffice, readOffice, removeDocument, renameOffice, renameService, splitNames, writeOffice } = await import(new URL("office-data.js", JS));
const { explainText, fixAll, missingAnswers, repairJson } = await import(new URL("file-errors.js", JS));
const { checkFiles, sharedId, visitOrder } = await import(new URL("office-files.js", JS));
const { BROKEN_EXAMPLE, TEMPLATE } = await import(new URL("validator-text.js", JS));

function fill(name, service, needs, issues, others = []) {
  const data = newOffice();
  renameOffice(data, name, others.map((file) => file.organization.id));
  renameService(data, data.services[0], service);
  for (const need of needs) addDocument(data, data.services[0], "needs", need, others);
  for (const issue of issues) addDocument(data, data.services[0], "issues", issue, others);
  return data;
}

test("a filled form is a valid file, in any alphabet", () => {
  for (const words of [["Gym", "Join", ["Photo ID"], ["Card"]], ["مكتب السكن", "غرفة", ["جواز سفر", "رسالة"], ["عقد"]], ["2nd Office!", "24h visa", [], ["100"]]]) {
    assert.deepEqual(explainText(writeOffice(fill(...words))).errors, [], words[0]);
  }
});

test("offices typed separately connect when a name is the same, whatever the capitals", () => {
  const club = fill("Club", "Join", ["Health check"], ["Membership"]);
  const doctor = fill("Doctor", "Visit", ["membership "], ["HEALTH CHECK"], [club]);
  assert.equal(doctor.documents.membership, "Membership");
  assert.equal(checkFiles([club, doctor].map(writeOffice)).loops.length, 1);
});

test("a half-filled form is a draft, not a mistake, and does not stop the others", () => {
  const club = fill("Club", "Join", ["Health check"], ["Membership"]);
  const doctor = fill("Doctor", "Visit", ["Membership"], ["Health check"], [club]);
  const draft = newOffice();
  renameOffice(draft, "Bank", []);
  const { files, used, loops } = checkFiles([club, draft, doctor].map(writeOffice));
  assert.equal(files[1].draft, true);
  assert.deepEqual(missingAnswers(files[1].errors), ["what people come for", "what people leave with"]);
  assert.deepEqual([used, loops.length], [[0, 2], 1]);
});

test("the form keeps what it does not show, and a file's own ids", () => {
  const data = readOffice(TEMPLATE);
  renameOffice(data, "Town Library", []);
  assert.equal(data.organization.id, "town_library", "An id made from the name follows it.");
  data.organization.id = "lib";
  renameOffice(data, "Library", []);
  assert.equal(data.organization.id, "lib");
  assert.equal(data.services[0].needs[1].accepts_instead[0].exception_notes, "Dated within 3 months.");
  addDocument(data, data.services[0], data.services[0].needs[0], "Passport", []);
  removeDocument(data, data.services[0], "needs", 1);
  assert.deepEqual(Object.keys(data.documents), ["photo_id", "library_card", "passport"]);
  assert.deepEqual(explainText(writeOffice(data)).errors, []);
});

test("two services or offices with one name get two ids", () => {
  const data = fill("Bank", "Visit", [], ["Letter"]);
  addService(data);
  renameService(data, data.services[1], "Visit");
  assert.deepEqual(data.services.map((service) => service.id), ["visit", "visit_2"]);
  assert.equal(fill("Bank", "Visit", [], ["Card"], [data]).organization.id, "bank_2");
  assert.deepEqual(sharedId([{ organization: { id: "a" } }, { organization: { id: "b" } }, { organization: { id: "a" } }]), [0, 2]);
});

test("several documents can be typed at once, and a comma in brackets is part of the name", () => {
  assert.deepEqual(splitNames("Photo ID, Lease (Building C, floor 2); Card,"), ["Photo ID", "Lease (Building C, floor 2)", "Card"]);
});

test("an empty form is an empty text, and a broken file is not shown as a form", () => {
  assert.equal(writeOffice(readOffice("")), "");
  for (const text of ["hello", "[]", "{}", '{"organization": {}, "documents": {}, "services": [1]}']) assert.equal(readOffice(text), null, text);
});

test("text that is no requires.json is named for what it is", () => {
  const says = (text) => explainText(text).errors.map((error) => error.reason).join();
  assert.match(says("I need a lease"), /plain text.*form/);
  assert.match(says("<!doctype html>"), /web page/);
  assert.match(says('{"name": "my-app", "version": "1.0.0"}'), /not a requires\.json file/);
});

test("punctuation is repaired, without touching what is inside quotes", () => {
  const wanted = { a: "x, ] // y", b: [1, 2], c: "z" };
  assert.deepEqual(JSON.parse(repairJson('{ // note\n "a": "x, ] // y"\n "b": [1, 2,],\n “c”: “z”,\n}')), wanted);
  assert.equal(repairJson('{"a": '), null);
  assert.equal(explainText('{\n "requires_version": 1,\n}').errors[0].line, 3);
});

test("each mistake has its line, and the safe repairs leave only what a person must answer", () => {
  const { errors } = explainText(BROKEN_EXAMPLE);
  const lines = BROKEN_EXAMPLE.split("\n");
  for (const [field, words] of [["accept_instead", '"accept_instead"'], ["needs[0].document", '"Photo ID"'], ["needs[2].document", '"proof_of_address"']]) {
    assert.ok(lines[errors.find((error) => error.field.endsWith(field)).line - 1].includes(words), field);
  }
  const left = explainText(fixAll(BROKEN_EXAMPLE)).errors;
  assert.deepEqual(left.map((error) => error.field), ["services[0].issues"]);
});

test("an unknown field is never removed without asking", () => {
  const text = JSON.stringify({ ...JSON.parse(TEMPLATE), opening_hours: "9-5" });
  assert.equal(explainText(text).errors[0].safe, false);
  assert.ok(fixAll(text).includes("opening_hours"));
});

test("an order is given only when it works for every service", () => {
  const bank = fill("Bank", "Open", ["Photo"], ["Letter"]);
  const home = fill("Housing", "Rent", ["Letter"], ["Lease"], [bank]);
  assert.deepEqual(visitOrder(checkFiles([home, bank].map(writeOffice)).graph).map((service) => service.organization.name), ["Bank", "Housing"]);
  const loop = [fill("A", "a", ["Y"], ["X"]), fill("B", "b", ["X"], ["Y"])];
  assert.equal(visitOrder(checkFiles(loop.map(writeOffice)).graph), null);
});
