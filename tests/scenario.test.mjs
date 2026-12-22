// Tests the demo's three published requires.json files with the real engine and hub code.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { buildGraph, findBreaks, findLoops, makePlan } from "../packages/requires-json/lib/graph.js";
import { validateRequires } from "../packages/requires-json/lib/validate.js";

const readJson = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
const files = await Promise.all(["palm-bank", "brightgrid", "harbour-lettings"].map((name) => readJson(`../sites/${name}/requires.json`)));
const { goals } = await readJson("../sites/which-first/site.json");
const graph = buildGraph(files);
const BANK = "palm_bank/open_account";
const POWER = "brightgrid/start_service";
const RESERVE = "harbour_lettings/reserve_home";
const LEASE = "harbour_lettings/sign_lease";
const steps = (...held) => makePlan(graph, held, goals).steps.map((step) => step.service);

test("the files are valid and use ten document types", () => {
  for (const file of files) assert.deepEqual(validateRequires(file), []);
  assert.equal(graph.documents.size, 10);
});

test("offices that share a document id use the same name for it", () => {
  for (const file of files) {
    for (const [id, name] of Object.entries(file.documents)) assert.equal(name, graph.documents.get(id));
  }
});

test("there is exactly one loop: bank, utility, landlord, bank", () => {
  const loops = findLoops(graph);
  assert.equal(loops.length, 1);
  assert.deepEqual(loops[0].map((edge) => edge.from), [BANK, POWER, LEASE]);
  assert.equal(findBreaks(graph, loops[0]).length, 3);
});

test("three different documents break it at three different offices", () => {
  assert.deepEqual(steps("photo_id", "temporary_stay_letter"), [BANK, LEASE, POWER]);
  assert.deepEqual(steps("photo_id", "guarantor_letter"), [LEASE, POWER, BANK]);
  assert.deepEqual(steps("photo_id", "job_offer_letter"), [RESERVE, POWER, BANK, LEASE]);
  assert.deepEqual(steps("photo_id", "recent_payslips"), [RESERVE, POWER, BANK, LEASE]);
});

test("with only a photo ID it is honestly blocked, and says what would help", () => {
  const plan = makePlan(graph, ["photo_id"], goals);
  assert.equal(plan.status, "blocked");
  assert.deepEqual(plan.steps, []);
  assert.deepEqual(new Set(plan.unlocks.flat()), new Set(["temporary_stay_letter", "guarantor_letter", "job_offer_letter", "recent_payslips"]));
  assert.ok(plan.unlocks.every((set) => set.length === 1));
});

test("without a photo ID, two documents are needed", () => {
  const plan = makePlan(graph, [], goals);
  assert.ok(plan.unlocks.every((set) => set.length === 2 && set.includes("photo_id")));
});

test("every possible checklist gives a plan that really works, or a truthful block", () => {
  const all = [...graph.documents.keys()];
  for (let mask = 0; mask < 2 ** all.length; mask += 1) {
    const held = all.filter((_, index) => mask & (2 ** index));
    const plan = makePlan(graph, held, goals);
    // Walk the steps by hand: each must use only documents available at that moment.
    const have = new Set(held);
    for (const step of plan.steps) {
      const service = graph.services.get(step.service);
      assert.equal(step.uses.length, service.needs.length);
      for (const [index, use] of step.uses.entries()) {
        const need = service.needs[index];
        assert.ok(have.has(use.document));
        assert.ok([need.document, ...(need.accepts_instead || []).map((option) => option.document)].includes(use.document));
      }
      service.issues.forEach((id) => have.add(id));
    }
    const reached = goals.every((goal) => have.has(goal));
    assert.equal(plan.status !== "blocked", reached);
    if (plan.status === "blocked") {
      for (const set of plan.unlocks) assert.notEqual(makePlan(graph, [...held, ...set], goals).status, "blocked");
    }
  }
});
