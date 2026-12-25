import assert from "node:assert/strict";
import { test } from "node:test";
import { moodFor } from "../sites/which-first/js/mascot.js";

test("the mascot's mood follows the chat", () => {
  const ready = { state: "ready" };
  assert.equal(moodFor({}), "sleeping"); // Still connecting.
  assert.equal(moodFor({ state: "needs-key", typing: true, failed: true }), "sleeping");
  assert.equal(moodFor({ state: "needs-key", rest: "awake", failed: true }), "calm");
  assert.equal(moodFor({ state: "needs-key", rest: "awake", typing: true }), "reading");
  assert.equal(moodFor({ state: "needs-key", rest: "drowsy", typing: true }), "drowsy");
  assert.equal(moodFor({ ...ready, rest: "sleeping" }), "calm"); // With a key it never sleeps.
  assert.equal(moodFor({ state: "failed" }), "worried");
  assert.equal(moodFor(ready), "calm");
  assert.equal(moodFor({ ...ready, typing: true }), "reading");
  assert.equal(moodFor({ ...ready, working: true, typing: true }), "thinking");
  assert.equal(moodFor({ ...ready, failed: true }), "worried");
  assert.equal(moodFor({ ...ready, failed: true, working: true }), "thinking"); // Trying again.
  assert.equal(moodFor({ ...ready, working: true, waiting: true }), "asking");
});
