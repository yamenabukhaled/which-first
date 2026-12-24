// Says what is wrong with one requires.json in plain words, where it is, and, when there is
// only one sensible repair, the repaired text. No page code.
import { validateRequires } from "./requires-json/validate.js";
import { idFrom, readError } from "./validator-text.js";

const FIELDS = {
  "": ["requires_version", "organization", "documents", "services"],
  organization: ["id", "name"],
  services: ["id", "name", "needs", "issues", "exception_notes"],
  needs: ["document", "accepts_instead"],
  accepts_instead: ["document", "exception_notes", "owed_within_days"],
};
const pretty = (value) => JSON.stringify(value, null, 2);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @param {string} text One requires.json.
 * @return {object} {errors, draft, file}.
 *   errors  {field, label, reason, line, fix, fixLabel, safe}[]. "fix" is the whole repaired text,
 *           "line" starts at 1 (0 = unknown), and "safe" means the repair loses nothing.
 *   draft   true when nothing is wrong and only answers are missing, as in a half-filled form.
 *   file    the parsed file when it is valid.
 */
export function explainText(text) {
  let file;
  try {
    file = JSON.parse(text);
  } catch (error) {
    return { errors: [brokenJson(text, error)], draft: false, file: null };
  }
  if (!isObject(file) || !FIELDS[""].some((key) => key in file)) {
    return { errors: [whole("This is JSON, but not a requires.json file: it has none of its fields.")], draft: false, file: null };
  }
  const errors = validateRequires(file).map(readError);
  if (!errors.length) return { errors, draft: false, file };
  return {
    errors: errors.map((error) => ({
      fix: null, fixLabel: "", safe: false,
      ...error,
      label: describeField(file, error.field),
      line: lineAt(text, positionOf(text, stepsOf(error.field))),
      ...repair(file, error),
    })),
    draft: errors.every(({ field }) => isUnanswered(file, field)),
    file: null,
  };
}

/** Apply every repair that loses nothing, one after another. */
export function fixAll(text) {
  let fixed = text;
  for (let round = 0; round < 100; round += 1) {
    const next = explainText(fixed).errors.find((error) => error.safe);
    if (!next) break;
    fixed = next.fix;
  }
  return fixed;
}

/** What a half-filled form still needs, in words. */
export function missingAnswers(errors) {
  const words = errors.map(({ field }) => (field === "organization.name" ? "the office's name"
    : /\.name$/.test(field) ? "what people come for"
      : /\.issues$/.test(field) ? "what people leave with" : ""));
  return [...new Set(words)].filter(Boolean);
}

const whole = (reason, more = {}) => ({ field: "file", label: "The whole file", reason, line: 0, fix: null, fixLabel: "", safe: false, ...more });

function isUnanswered(file, field) {
  if (!/^(organization\.(id|name)|documents|services\[\d+\]\.(id|name|issues))$/.test(field)) return false;
  const value = valueAt(file, stepsOf(field));
  return value === "" || (typeof value === "object" && value !== null && !Object.keys(value).length);
}

// ---- text that is not JSON
function brokenJson(text, error) {
  if (/^\s*</.test(text)) return whole("This is a web page, not a requires.json file.");
  if (!/^\s*[{[]/.test(text)) return whole("This is plain text, not a requires.json file. The form can write the file for you.");
  const place = /line (\d+)/.exec(error.message) || [];
  const position = /position (\d+)/.exec(error.message);
  const line = Number(place[1]) || (position ? lineAt(text, Number(position[1])) : 0);
  const fix = repairJson(text);
  return whole(
    `${line ? `Something is off near line ${line}` : "Something is off in this text"}. ${fix ? "It is only punctuation, such as a comma or a quote." : "Look for a missing comma, quote or bracket."}`,
    { line, fix, fixLabel: "Fix the punctuation", safe: Boolean(fix) },
  );
}

/** Repair the usual slips: a comma too many or too few, curly quotes, comments. Null if that is not enough. */
export function repairJson(text) {
  const tokens = /("(?:[^"\\\n]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[“”„]([^“”„"\n]*)[“”„]/g;
  let fixed = text.replace(tokens, (all, string, curly) => string ?? (curly === undefined ? "" : `"${curly}"`));
  fixed = fixed.replace(/("(?:[^"\\\n]|\\.)*")|,(?=\s*[}\]])/g, (all, string) => string ?? "");
  fixed = fixed.replace(/("(?:[^"\\\n]|\\.)*"|[}\]]|\b(?:true|false|null|\d+))(?=\s*\n\s*["{])/g, "$1,");
  try {
    return pretty(JSON.parse(fixed));
  } catch {
    return null;
  }
}

// ---- one field
function repair(file, { field, reason }) {
  const steps = stepsOf(field);
  const key = steps.at(-1);
  const changed = structuredClone(file);
  const parent = valueAt(changed, steps.slice(0, -1));
  const value = parent?.[key];
  const done = (fixLabel, words, safe = true) => ({ reason: words, fix: pretty(changed), fixLabel, safe });

  if (reason.startsWith("This field is not in the specification")) {
    const kind = steps.length === 1 ? "" : steps.slice(0, -1).findLast((step) => typeof step === "string");
    const meant = FIELDS[kind]?.find((name) => !(name in parent) && distance(name, String(key)) <= 2);
    if (!isObject(parent) || !(key in parent)) return {};
    if (meant) {
      parent[meant] = value;
      delete parent[key];
      return done(`Change to ${meant}`, `There is no field "${key}". Did you mean "${meant}"?`);
    }
    delete parent[key];
    return done("Remove it", `There is no field "${key}" in a requires.json file.`, false);
  }
  if (/must list at least one document id/i.test(reason)) return { reason: "Nothing is listed. People have to leave with at least one document." };
  if (field === "requires_version") {
    changed.requires_version = 1;
    return done("Set it to 1", reason);
  }
  if (/such as "photo_id"/.test(reason) && typeof value === "string" && value.trim() && steps[0] === "services" && (key === "document" || typeof key === "number")) {
    const known = Object.entries(isObject(file.documents) ? file.documents : {}).find(([, name]) => String(name).trim().toLowerCase() === value.trim().toLowerCase());
    if (!known) return { reason: `"${value}" is a name. The file needs a short id here, such as "photo_id".` };
    parent[key] = known[0];
    return done(`Use ${known[0]}`, `"${value}" is the document's name. The file needs its id here: "${known[0]}".`);
  }
  if (/has no name in "documents"/.test(reason) && isObject(changed.documents)) {
    const name = value[0].toUpperCase() + value.slice(1).replaceAll("_", " ");
    changed.documents[value] = name;
    return done(`Add "${name}"`, `"${value}" is used here, but "documents" does not list it.`);
  }
  if (/such as "photo_id"/.test(reason) && key === "id" && typeof parent?.name === "string" && idFrom(parent.name)) {
    parent.id = idFrom(parent.name);
    return done(`Use ${parent.id}`, value === undefined ? "The id is missing." : reason);
  }
  return {};
}

/** Where a field is, in the words of the form. */
function describeField(file, field) {
  const steps = stepsOf(field);
  if (steps[0] === "organization") return "The office";
  if (steps[0] === "documents") return steps[1] ? `Document "${steps[1]}"` : "The list of documents";
  if (steps[0] !== "services" || steps.length < 2) return steps[0] === "services" ? "The list of services" : "The file";
  const name = valueAt(file, ["services", steps[1], "name"]);
  const service = typeof name === "string" && name ? name : `Service ${steps[1] + 1}`;
  if (steps[2] === "issues") return `${service}: what people leave with`;
  if (steps[2] === "needs") return `${service}: what people bring${typeof steps[3] === "number" ? `, number ${steps[3] + 1}` : ""}`;
  return service;
}

// ---- paths such as services[0].needs[1].document
function stepsOf(field) {
  if (field.startsWith("documents.")) return ["documents", field.slice(10)]; // A wrong id can hold any character.
  return [...field.matchAll(/\[(\d+)\]|[^.[\]]+/g)].map(([text, index]) => (index === undefined ? text : Number(index)));
}

function valueAt(value, steps) {
  return steps.reduce((inner, step) => inner?.[step], value);
}

const lineAt = (text, position) => text.slice(0, position).split("\n").length;

/** The position of a field in valid JSON text. For a field that is missing: of what should hold it. */
function positionOf(text, steps) {
  let at = 0;
  const read = (pattern) => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0] ?? "";
    at += found.length;
    return found;
  };
  const space = () => read(/\s*/y);
  const string = () => read(/"(?:[^"\\]|\\.)*"/y);
  const skip = () => {
    let depth = 0;
    do {
      space();
      if (text[at] === '"') string();
      else if ("{[".includes(text[at])) { depth += 1; at += 1; }
      else if ("}]".includes(text[at])) { depth -= 1; at += 1; }
      else if (",:".includes(text[at])) at += 1;
      else if (!read(/[^\s,:{}[\]"]+/y)) return;
    } while (depth > 0);
  };
  let start = 0;
  for (const step of steps) {
    space();
    const isList = text[at] === "[";
    if (!isList && text[at] !== "{") return start;
    at += 1;
    for (let index = 0; ; index += 1) {
      space();
      if (at >= text.length || "}]".includes(text[at])) return start;
      const here = at;
      let key = index;
      if (!isList) {
        key = JSON.parse(string());
        space();
        at += 1; // The colon.
      }
      if (key === step) {
        start = here;
        break;
      }
      skip();
      space();
      if (text[at] === ",") at += 1;
    }
  }
  return start;
}

/** How many letters to change to turn one word into another. */
function distance(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
