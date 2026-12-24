// The conditions of an accepted substitute as one text. Every page and assistant uses this, so
// a deadline is written once in requires.json, as a number, and never hides in the notes.

/**
 * @param {string} note The office's exception_notes, or "".
 * @param {number} days owed_within_days, or 0 when nothing is owed later.
 * @param {string} name The readable name of the document that was replaced.
 * @return {string} Such as "It must show your name. Bring the Utility bill within 90 days."
 */
export function conditionText(note, days, name) {
  const owed = days ? `Bring the ${name.replace(/\s*\(.*\)$/, "")} within ${days === 1 ? "1 day" : `${days} days`}.` : "";
  return [note, owed].filter(Boolean).join(" ");
}
