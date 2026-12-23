// Tests what the assistant can read and change on the validator page.
// Run "npm run build" first.
import assert from "node:assert/strict";
import test from "node:test";

const JS = new URL("../dist/local/which-first/js/", import.meta.url);
const { describeOffices, officeDetails, planOffice, planRuleChange } = await import(new URL("office-assistant.js", JS));
const { EXAMPLES } = await import(new URL("examples.js", JS));
const { explainText } = await import(new URL("file-errors.js", JS));

const service = (name, needs, gives, more = {}) => ({ name, needs: needs.map((need) => (typeof need === "string" ? { document: need } : need)), gives, ...more });
/** The offices' texts after each plan is saved. */
const save = (texts, ...offices) => offices.reduce((all, [office, ...services]) => {
  const plan = planOffice(all, { office, services });
  assert.equal(plan.ok, true, plan.reason);
  return plan.index < 0 ? [...all, plan.text] : all.map((text, index) => (index === plan.index ? plan.text : text));
}, texts);

const CIRCLE = [
  ["Library", service("Get a card", ["Proof of address"], ["Library card"])],
  ["Post Office", service("Register", ["library card"], ["Proof of address"])],
];

test("words become valid files that connect by name, in any alphabet", () => {
  const texts = save([], ...CIRCLE, ["مكتب السكن", service("غرفة", ["جواز سفر"], ["عقد"])]);
  for (const text of texts) assert.deepEqual(explainText(text).errors, []);
  const page = describeOffices(texts);
  assert.equal(page.loop_count, 1);
  assert.equal(page.offices[2].services[0].gives[0], "عقد");
});

test("an office keeps its ids and unmentioned conditions, and says what is gone", () => {
  const first = save([], ["Bank", service("Open an account", [{ document: "Lease", accepts_instead: [{ document: "Guarantor letter", condition: "Signed this month." }] }], ["Bank card"])]);
  const again = { office: "bank", services: [service("open an account", [{ document: "Lease", accepts_instead: [{ document: "Guarantor letter" }] }], ["Bank letter"])] };
  const plan = planOffice(first, again);
  assert.equal(plan.index, 0);
  assert.deepEqual(plan.removed, ["Bank card"]);
  assert.match(plan.text, /Signed this month/);
  assert.equal(JSON.parse(plan.text).services[0].id, JSON.parse(first[0]).services[0].id);
  assert.match(JSON.stringify(officeDetails(plan)), /Lease, or Guarantor letter \(Signed this month\.\)/);
});

test("it refuses an office without a name, a service or anything to give", () => {
  assert.equal(planOffice([], { office: " ", services: [] }).ok, false);
  assert.equal(planOffice([], { office: "Gym", services: [] }).ok, false);
  assert.match(planOffice([], { office: "Gym", services: [service("Join", [], [])] }).reason, /what people leave with/);
  const broken = '{"requires_version":1,"organization":{"id":"gym","name":"Gym"},"documents":[]}';
  assert.match(planOffice([broken], { office: "Gym", services: [service("Join", [], ["Card"])] }).reason, /has mistakes/);
});

test("a change comes from the page's own list, or from a document outside the loop", () => {
  const closed = save([], ...CIRCLE);
  assert.ok(describeOffices(closed).loops[0].places_for_a_new_rule.length);
  const change = { office: "Post Office", instead_of: "Library card" };
  assert.equal(planRuleChange(closed, { ...change, ask_first: "Proof of address" }).ok, false);
  const plan = planRuleChange(closed, { ...change, ask_first: "Passport" });
  assert.equal(plan.isNew, true);
  assert.equal(plan.fix.loopsLeft, 0);

  const open = save([], CIRCLE[0], ["Post Office", service("Register", [{ document: "Library card", accepts_instead: [{ document: "Passport" }] }], ["Proof of address"])]);
  const [offered] = describeOffices(open).loops[0].changes_that_open_it;
  assert.deepEqual(offered, { office: "Post Office", ask_first: "Passport", instead_of: "Library card", loops_left: 0 });
  assert.equal(planRuleChange(open, offered).isNew, false);
  assert.equal(planRuleChange([open[0]], offered).ok, false);
});

test("every example can be described, broken files too", () => {
  for (const [name, texts] of Object.entries(EXAMPLES)) {
    const page = describeOffices(texts, { isExample: true });
    assert.equal(page.offices.length, texts.length, name);
    assert.equal(page.is_example, true);
  }
  assert.ok(describeOffices(EXAMPLES.broken).offices[0].mistakes.length);
  assert.deepEqual(describeOffices([]).offices, []);
});
