// What the offices confirmed, and what the visitor still owes them. Saved in this browser
// only: a deadline that a reload forgets would be worse than none. No DOM in here.
const KEY = "which-first.receipts.v1";
const DAY = 24 * 60 * 60 * 1000;

/** The saved receipts. Anything unreadable is left out. */
export function readReceipts(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter(isReceipt) : [];
  } catch {
    return [];
  }
}

export function saveReceipts(storage, receipts) {
  try {
    storage.setItem(KEY, JSON.stringify(receipts));
  } catch {
    // Storage is full or blocked. The receipts still work until the page closes.
  }
}

function isReceipt(item) {
  const texts = [item?.key, item?.service, item?.partner, item?.reference];
  return texts.every((text) => typeof text === "string")
    && Array.isArray(item.owed)
    && item.owed.every((entry) => typeof entry?.document === "string" && !Number.isNaN(Date.parse(entry.due)));
}

/** A day as "2027-03-24", in the visitor's own time zone. */
export function dayAfter(days, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const two = (number) => String(number).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** Whole days from today to a day. Below 0, it has passed. */
export function daysUntil(due, now = new Date()) {
  return Math.round((Date.parse(due) - Date.parse(dayAfter(0, now))) / DAY);
}

/** "24 Mar 2027". */
export function readableDay(due) {
  return new Date(`${due}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const dayAfterDue = (due) => new Date(Date.parse(due) + DAY).toISOString().slice(0, 10);
const compact = (day) => day.replaceAll("-", ""); // "20270324"

/** A link that opens Google Calendar with the same all-day event filled in, for the visitor to save. */
export function googleCalendarLink({ title, details, due }) {
  const link = new URL("https://calendar.google.com/calendar/render");
  link.search = new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${compact(due)}/${compact(dayAfterDue(due))}`, details });
  return link.href;
}

/**
 * One calendar file for one deadline: an all-day event with a reminder a week before.
 *
 * @param {object} event {title, details, due, id}.
 * @return {string} The text of an .ics file (RFC 5545).
 */
export function calendarFile({ title, details, due, id }, now = new Date()) {
  const escape = (text) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");
  const stamp = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Which First//Planner//EN",
    "BEGIN:VEVENT", `UID:${id}@which-first`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(due)}`, `DTEND;VALUE=DATE:${compact(dayAfterDue(due))}`,
    `SUMMARY:${escape(title)}`, `DESCRIPTION:${escape(details)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(title)}`, "TRIGGER:-P7D", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** The format allows 75 bytes in a line. A longer one goes on after a line break and a space. */
function fold(line) {
  const parts = [""];
  let bytes = 0;
  for (const letter of line) {
    const size = new TextEncoder().encode(letter).length;
    if (bytes + size > 74) {
      parts.push("");
      bytes = 0;
    }
    parts[parts.length - 1] += letter;
    bytes += size;
  }
  return parts.join("\r\n ");
}
