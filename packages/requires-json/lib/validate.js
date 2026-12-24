// Validates one requires.json file. Plain JavaScript, no dependencies, browser or Node.
// It enforces requires.schema.json plus the two rules a JSON Schema cannot express:
// every document id must be named in "documents", and ids must not repeat.

const ID = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_TEXT = 500;
const MAX_DAYS = 3650;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Check a parsed requires.json file.
 *
 * @param {unknown} file The parsed JSON.
 * @return {string[]} One readable message per problem. Empty means valid.
 */
export function validateRequires(file) {
  const errors = [];
  if (!isObject(file)) return ["The file must be a JSON object."];

  const onlyKeys = (value, allowed, where) => {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) errors.push(`${where}: unknown field "${key}".`);
    }
  };
  const checkId = (value, where) => {
    const ok = typeof value === "string" && ID.test(value);
    if (!ok) errors.push(`${where}: must be an id such as "photo_id" (lowercase letters, digits, _).`);
    return ok;
  };
  const checkText = (value, where) => {
    if (typeof value !== "string" || !value.length || value.length > MAX_TEXT) {
      errors.push(`${where}: must be text of 1 to ${MAX_TEXT} characters.`);
    }
  };
  const checkDocument = (value, where) => {
    if (checkId(value, where) && isObject(file.documents) && !Object.hasOwn(file.documents, value)) {
      errors.push(`${where}: "${value}" has no name in "documents".`);
    }
  };

  onlyKeys(file, ["$schema", "requires_version", "organization", "documents", "services"], "file");
  if (file.$schema !== undefined && typeof file.$schema !== "string") errors.push("$schema: must be text.");
  if (file.requires_version !== 1) errors.push("requires_version: must be 1.");

  if (!isObject(file.organization)) {
    errors.push("organization: must be an object with id and name.");
  } else {
    onlyKeys(file.organization, ["id", "name"], "organization");
    checkId(file.organization.id, "organization.id");
    checkText(file.organization.name, "organization.name");
  }

  if (!isObject(file.documents) || !Object.keys(file.documents).length) {
    errors.push("documents: must map at least one document id to its name.");
  } else {
    for (const [id, name] of Object.entries(file.documents)) {
      checkId(id, `documents.${id}`);
      checkText(name, `documents.${id}`);
    }
  }

  if (!Array.isArray(file.services) || !file.services.length) {
    errors.push("services: must be a list with at least one service.");
    return errors;
  }
  const serviceIds = new Set();
  file.services.forEach((service, index) => {
    const where = `services[${index}]`;
    if (!isObject(service)) {
      errors.push(`${where}: must be an object.`);
      return;
    }
    onlyKeys(service, ["id", "name", "needs", "issues", "exception_notes"], where);
    if (checkId(service.id, `${where}.id`)) {
      if (serviceIds.has(service.id)) errors.push(`${where}.id: "${service.id}" is used twice.`);
      serviceIds.add(service.id);
    }
    checkText(service.name, `${where}.name`);
    if (service.exception_notes !== undefined) checkText(service.exception_notes, `${where}.exception_notes`);

    if (!Array.isArray(service.issues) || !service.issues.length) {
      errors.push(`${where}.issues: must list at least one document id.`);
    } else {
      service.issues.forEach((id, i) => checkDocument(id, `${where}.issues[${i}]`));
      if (new Set(service.issues).size !== service.issues.length) errors.push(`${where}.issues: lists a document twice.`);
    }

    if (!Array.isArray(service.needs)) {
      errors.push(`${where}.needs: must be a list (it may be empty).`);
      return;
    }
    const needed = new Set();
    service.needs.forEach((need, n) => {
      const needWhere = `${where}.needs[${n}]`;
      if (!isObject(need)) {
        errors.push(`${needWhere}: must be an object with a document.`);
        return;
      }
      onlyKeys(need, ["document", "accepts_instead"], needWhere);
      checkDocument(need.document, `${needWhere}.document`);
      if (needed.has(need.document)) errors.push(`${needWhere}.document: "${need.document}" is needed twice.`);
      needed.add(need.document);
      if (need.accepts_instead === undefined) return;
      if (!Array.isArray(need.accepts_instead)) {
        errors.push(`${needWhere}.accepts_instead: must be a list.`);
        return;
      }
      need.accepts_instead.forEach((option, o) => {
        const optionWhere = `${needWhere}.accepts_instead[${o}]`;
        if (!isObject(option)) {
          errors.push(`${optionWhere}: must be an object with a document.`);
          return;
        }
        onlyKeys(option, ["document", "exception_notes", "owed_within_days"], optionWhere);
        checkDocument(option.document, `${optionWhere}.document`);
        if (option.document === need.document) errors.push(`${optionWhere}.document: is the document it replaces.`);
        if (option.exception_notes !== undefined) checkText(option.exception_notes, `${optionWhere}.exception_notes`);
        const days = option.owed_within_days;
        if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS)) {
          errors.push(`${optionWhere}.owed_within_days: must be a whole number of days from 1 to ${MAX_DAYS}.`);
        }
      });
    });
  });
  return errors;
}
