// Tests what the validator says about offices it has never seen: other names, other rules,
// other alphabets. None of these are the planner's demo. Run "npm run build" first.
import assert from "node:assert/strict";
import test from "node:test";

const JS = new URL("../dist/local/which-first/js/", import.meta.url);
const { checkFiles, findLookalikes, mergeDocument, splitText } = await import(new URL("office-files.js", JS));
const { findFixes, findOpenings, tryDocument } = await import(new URL("loop-fixes.js", JS));
const { loopSummary } = await import(new URL("loop-summary.js", JS));
const { EXAMPLES } = await import(new URL("examples.js", JS));

/** A short way to write an office: needs and issues are document names; "A | B" accepts B for A. */
function office(name, needs, issues) {
  const id = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const all = [...needs.flatMap((need) => need.split(" | ")), ...issues];
  return {
    requires_version: 1,
    organization: { id: id(name), name },
    documents: Object.fromEntries(all.map((text) => [id(text), text])),
    services: [{
      id: "serve",
      name: `Visit ${name}`,
      needs: needs.map((need) => {
        const [first, ...others] = need.split(" | ").map(id);
        return { document: first, ...(others.length && { accepts_instead: others.map((document) => ({ document })) }) };
      }),
      issues: issues.map(id),
    }],
  };
}
const check = (files) => checkFiles(files.map((file) => JSON.stringify(file)));

const CLINIC = [
  office("Front Desk", ["Insurance number"], ["Patient card"]),
  office("Insurance Office", ["Doctor's report"], ["Insurance number"]),
  office("Clinic", ["Patient card"], ["Doctor's report"]),
];
const CLUB = [
  office("Swimming Club", ["Health check"], ["Membership"]),
  office("Sports Doctor", ["Membership | Club invitation"], ["Health check"]),
];
const NO_LOOP = [office("Library", ["Photo ID"], ["Library card"]), office("Print Shop", ["Library card"], ["Print account"])];

test("a hidden loop: two names for one document are asked about, then connected", () => {
  const files = structuredClone(CLINIC);
  files[2] = office("Clinic", ["Hospital patient card"], ["Doctor's report"]);
  const before = check(files);
  assert.equal(before.loops.length, 0, "The loop is hidden while the names differ.");
  const pairs = findLookalikes(files, before.graph);
  assert.equal(pairs.length, 1);
  assert.deepEqual([pairs[0].fromName, pairs[0].toName, pairs[0].neededBy, pairs[0].issuedBy], ["Hospital patient card", "Patient card", ["Clinic"], "Front Desk"]);
  const merged = mergeDocument(files, pairs[0].from, pairs[0].to);
  assert.equal(check(merged).loops.length, 1);
  assert.equal(merged[2].documents.patient_card, "Hospital patient card", "The office lost its own wording.");
});

test("no question about unrelated names, or about two documents one office lists apart", () => {
  for (const files of [CLINIC, CLUB, NO_LOOP]) assert.deepEqual(findLookalikes(files, check(files).graph), []);
  const files = [office("Agency", ["Job offer"], ["Room offer"]), office("Store", ["Room offer"], ["Key"])];
  assert.deepEqual(findLookalikes(files, check(files).graph), []);
});

test("two documents that one office asks for together cannot be connected", () => {
  assert.equal(mergeDocument([office("A", ["X", "Y"], ["Z"]), office("B", ["Z"], ["Y"])], "x", "y"), null);
});

test("with no substitutes there is no ready fix, but a named document from outside opens the loop", () => {
  const { graph, loops } = check(CLINIC);
  assert.deepEqual(findFixes(CLINIC, loops[0], 1), []);
  const openings = findOpenings(graph, loops[0]);
  assert.equal(openings.length, 3);
  for (const opening of openings) {
    for (const name of ["Emergency form", "رسالة", "123"]) {
      const fix = tryDocument(CLINIC, opening, name, 1);
      assert.equal(check(fix.files).loops.length, 0, name);
      assert.equal(fix.office.documents[fix.substitute], name);
      assert.equal(fix.office.services[0].needs[0].accepts_instead[0].document, opening.askedFor);
    }
  }
});

test("a document from inside the loop is refused as a way out", () => {
  const { graph, loops } = check(CLINIC);
  const desk = findOpenings(graph, loops[0]).find((opening) => opening.office === "Front Desk");
  assert.equal(tryDocument(CLINIC, desk, "doctor's REPORT", 1), null);
});

test("a ready fix is found for other offices too", () => {
  const { loops } = check(CLUB);
  const fixes = findFixes(CLUB, loops[0], 1);
  assert.deepEqual(fixes.map((fix) => [fix.office.organization.name, fix.substitute]), [["Sports Doctor", "club_invitation"]]);
});

test("the summary names every office and document, without ids or JSON", () => {
  const { graph, loops } = check(CLUB);
  const fixes = findFixes(CLUB, loops[0], 1);
  const open = loopSummary(graph, loops[0].edges, { fixes });
  assert.match(open, /Swimming Club \(Visit Swimming Club\) asks for: Health check\. It comes from Sports Doctor\./);
  assert.match(open, /already a way out:\n- Sports Doctor accepts Club invitation instead of Membership\./);
  const chosen = loopSummary(graph, loops[0].edges, { fix: fixes[0], order: ["Sports Doctor", "Swimming Club"] });
  assert.match(chosen, /order works: Sports Doctor, then Swimming Club\./);
  assert.match(chosen, /easier to find if Sports Doctor asked for Club invitation first, and still accepted Membership\./);
  for (const text of [open, chosen]) {
    assert.doesNotMatch(text, /[_{}[\]]/);
    assert.doesNotMatch(text, /nobody|new rule/, "Someone with an invitation can go first today.");
    assert.match(text, /none of these documents is still stuck/);
  }
});

test("only a document the visitor names is called a new rule", () => {
  const { graph, loops } = check(CLINIC);
  const { edges } = loops[0];
  assert.match(loopSummary(graph, edges), /so nobody can go first\.[^]*accepts anything else today/);
  const fix = findOpenings(graph, loops[0]).map((opening) => tryDocument(CLINIC, opening, "Passport", 1)).find(Boolean);
  assert.equal(fix.isNew, true);
  assert.match(loopSummary(graph, edges, { fix, order: ["A", "B"] }), /One new rule would open it\. .* asks for Passport first/);
});

test("a way out comes with the office's condition and the deadline", () => {
  const files = structuredClone(CLUB);
  const doctor = files.find((file) => file.organization.name === "Sports Doctor");
  Object.assign(doctor.services[0].needs.flatMap((need) => need.accepts_instead || [])[0], { exception_notes: "Signed this month.", owed_within_days: 30 });
  const { graph, loops } = check(files);
  const fixes = findFixes(files, loops[0], 1);
  assert.equal(fixes[0].condition, "Signed this month. Bring the Membership within 30 days.");
  assert.match(loopSummary(graph, loops[0].edges, { fixes }), /instead of Membership\. Signed this month\. Bring the Membership within 30 days\./);
});

test("the examples show what their names promise", () => {
  const loop = checkFiles(EXAMPLES.loop);
  assert.equal(loop.loops.length, 1);
  assert.deepEqual(findFixes(loop.files.map((entry) => entry.file), loop.loops[0], 1), []);
  assert.deepEqual(findLookalikes(loop.files.map((entry) => entry.file), loop.graph), []);
  const names = checkFiles(EXAMPLES.names);
  assert.equal(names.loops.length, 0);
  assert.deepEqual(findLookalikes(names.files.map((entry) => entry.file), names.graph).map((pair) => [pair.from, pair.to]), [["room_contract", "housing_contract"]]);
  assert.equal(checkFiles(EXAMPLES.broken).files[0].errors.length, 4);
});

test("a list becomes one text for each file, and broken text stays as it is", () => {
  assert.equal(splitText(JSON.stringify(CLINIC)).length, 3);
  assert.deepEqual(splitText("[{ broken"), ["[{ broken"]);
  const { files, graph } = checkFiles(["{ broken: 1 }", JSON.stringify(CLUB[0])]);
  assert.equal(files[0].errors[0].field, "file");
  assert.equal(files[1].errors.length, 0);
  assert.equal(graph, null);
});
