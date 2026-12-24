// The texts the validator page works with: the template people copy, the broken example, and
// the validator's messages split into a field and a reason. No page code, so it is easy to test.

export const TEMPLATE = `{
  "requires_version": 1,
  "organization": { "id": "city_library", "name": "City Library" },
  "documents": {
    "photo_id": "Photo ID",
    "proof_of_address": "Proof of address",
    "school_letter": "Letter from a school",
    "library_card": "Library card"
  },
  "services": [
    {
      "id": "join",
      "name": "Join the library",
      "needs": [
        { "document": "photo_id" },
        {
          "document": "proof_of_address",
          "accepts_instead": [
            {
              "document": "school_letter",
              "exception_notes": "Dated within 3 months.",
              "owed_within_days": 60
            }
          ]
        }
      ],
      "issues": ["library_card"]
    }
  ]
}`;

// Mistakes people really make: a name in place of an id, a misspelled field, a document
// that was never named, and a required list left out.
export const BROKEN_EXAMPLE = `{
  "requires_version": 1,
  "organization": { "id": "northside_mobile", "name": "Northside Mobile" },
  "documents": {
    "photo_id": "Photo ID",
    "bank_account_confirmation": "Bank account confirmation",
    "phone_contract": "Phone contract"
  },
  "services": [
    {
      "id": "start_plan",
      "name": "Start a phone plan",
      "needs": [
        { "document": "Photo ID" },
        {
          "document": "bank_account_confirmation",
          "accept_instead": [{ "document": "deposit_receipt" }]
        },
        { "document": "proof_of_address" }
      ]
    }
  ]
}`;

/**
 * Split one message from validateRequires() into the field it is about and the reason.
 *
 * @param {string} message Such as "services[0].issues: must list at least one document id."
 * @return {{field: string, reason: string}} The field's path in the file, and a sentence.
 */
export function readError(message) {
  const unknown = /^(.+?): unknown field "(.*)"\.$/s.exec(message);
  if (unknown) {
    const [, where, key] = unknown;
    return { field: where === "file" ? key : `${where}.${key}`, reason: "This field is not in the specification. Check the spelling." };
  }
  const colon = message.indexOf(": ");
  if (colon < 0) return { field: "file", reason: message };
  const reason = message.slice(colon + 2);
  return { field: message.slice(0, colon), reason: reason[0].toUpperCase() + reason.slice(1) };
}

/** An id made from a name's words, or "" for a name in an alphabet that ids cannot use. */
export function idFrom(name) {
  return name.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "").slice(0, 50);
}

const MAX_FILE_BYTES = 1000000; // Far above any real file. checkText() has its own, lower limit.

/** Why files the visitor picked cannot be opened, or "". Looks only at the names and sizes. */
export function filesProblem(files) {
  const other = files.find((file) => !/\.json$/i.test(file.name));
  if (other) return `${other.name} is not a .json file.`;
  const large = files.find((file) => file.size > MAX_FILE_BYTES);
  return large ? `${large.name} is too large. A requires.json file is usually a few kilobytes.` : "";
}

/** Turn what someone typed into the address of a requires.json file. A bare site gets the usual path. */
export function requiresAddress(typed) {
  const text = typed.trim();
  const local = /^(localhost|127\.0\.0\.1)([:/]|$)/.test(text);
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `${local ? "http" : "https"}://${text}`);
  } catch {
    throw new Error("Enter a web address, such as https://example.com/requires.json.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("The address must start with https:// or http://.");
  if (url.pathname === "/" && !url.search) url.pathname = "/requires.json";
  return url.href;
}
