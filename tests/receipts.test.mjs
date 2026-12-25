// Tests what the hub remembers after a confirmation. No build needed.
import assert from "node:assert/strict";
import test from "node:test";
import { calendarFile, dayAfter, daysUntil, googleCalendarLink, readReceipts, saveReceipts } from "../sites/which-first/js/receipts.js";

const storage = (text) => ({ text, getItem() { return this.text; }, setItem(key, value) { this.text = value; } });
const receipt = { key: "bank/open", service: "Open", partner: "Bank", reference: "PB-1234", owed: [{ document: "bill", due: "2027-03-24" }] };

test("receipts come back after a reload, and damaged ones are left out", () => {
  const box = storage(null);
  saveReceipts(box, [receipt]);
  assert.deepEqual(readReceipts(box), [receipt]);
  assert.deepEqual(readReceipts(storage("{broken")), []);
  assert.deepEqual(readReceipts(storage(JSON.stringify([null, { key: 1 }, { ...receipt, owed: [{ document: "bill", due: "soon" }] }, receipt]))), [receipt]);
});

test("deadlines count whole days in the visitor's own time zone", () => {
  const lateEvening = new Date(2026, 11, 24, 23, 59);
  assert.equal(dayAfter(0, lateEvening), "2026-12-24");
  assert.equal(dayAfter(90, lateEvening), "2027-03-24");
  assert.equal(daysUntil("2027-03-24", lateEvening), 90);
  assert.equal(daysUntil("2026-12-23", lateEvening), -1);
});

test("the Google Calendar link has the same all-day event", () => {
  const { origin, searchParams } = new URL(googleCalendarLink({ due: "2027-02-28", title: "Bring the bill & more", details: "one\ntwo" }));
  assert.equal(origin, "https://calendar.google.com");
  assert.equal(searchParams.get("dates"), "20270228/20270301");
  assert.equal(searchParams.get("text"), "Bring the bill & more");
});

test("the calendar file is a valid all-day event", () => {
  const text = calendarFile({ id: "PB-1234", due: "2027-02-28", title: "Bring the bill; now, please", details: "é".repeat(80) });
  assert.match(text, /DTSTART;VALUE=DATE:20270228\r\nDTEND;VALUE=DATE:20270301\r\n/);
  assert.match(text, /SUMMARY:Bring the bill\\; now\\, please\r\n/);
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  for (const line of text.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
});
