// The form's side of a requires.json: the same file, edited by name instead of by id.
// Every function changes a plain object. No page code.
import { documentIdFor } from "./office-files.js";
import { idFrom } from "./validator-text.js";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const newService = () => ({ id: "", name: "", needs: [], issues: [] });

/** "Photo ID, Lease" is two documents. A comma inside brackets belongs to the name. */
export function splitNames(text) {
  return text.split(/[,;\n](?![^(]*\))/).map((name) => name.trim()).filter(Boolean);
}

/** A new office. "issues" are names of documents it is known to give. */
export function newOffice(files = [], issues = []) {
  const data = { requires_version: 1, organization: { id: "", name: "" }, documents: {}, services: [newService()] };
  for (const name of issues) addDocument(data, data.services[0], "issues", name, files);
  return data;
}

/**
 * The file as the form can show it, or null when the text is too broken for that.
 * Anything the form does not show, such as a condition, stays in the object.
 */
export function readOffice(text) {
  if (!text.trim()) return newOffice();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const { organization, documents, services } = isObject(data) ? data : {};
  if (!isObject(organization) || !isObject(documents) || !Array.isArray(services) || !services.length) return null;
  const isNeed = (need) => isObject(need) && typeof need.document === "string"
    && (need.accepts_instead === undefined || (Array.isArray(need.accepts_instead) && need.accepts_instead.every((option) => isObject(option) && typeof option.document === "string")));
  const isList = (list, test) => list === undefined || (Array.isArray(list) && list.every(test));
  const fits = services.every((service) => isObject(service) && isList(service.needs, isNeed) && isList(service.issues, (id) => typeof id === "string"));
  return fits ? data : null;
}

/** The text for the editor. A form with no answers is an empty text. */
export function writeOffice(data) {
  const blank = !data.organization.name && !Object.keys(data.documents).length && data.services.every((service) => !service.name);
  return blank ? "" : JSON.stringify(data, null, 2);
}

/** Rename an office. Its id follows the name only when the id was made from the old name. */
export function renameOffice(data, name, otherIds) {
  data.organization.id = followName(data.organization, name, "office", otherIds);
  data.organization.name = name;
}

export function renameService(data, service, name) {
  service.id = followName(service, name, "service", data.services.filter((other) => other !== service).map((other) => other.id));
  service.name = name;
}

function followName({ id, name: oldName }, name, fallback, taken) {
  const made = (text) => (text ? idFrom(text) || fallback : "");
  if (id && id.replace(/_\d+$/, "") !== made(oldName) && id !== made(oldName)) return id;
  const base = made(name.trim());
  let next = base;
  for (let n = 2; base && taken.includes(next); n += 1) next = `${base}_${n}`;
  return next;
}

export function addService(data) {
  data.services.push(newService());
}

export function removeService(data, service) {
  data.services.splice(data.services.indexOf(service), 1);
  forgetUnused(data);
}

/**
 * Add a document by its name. A name that any office uses already gets the same id, so the
 * offices connect.
 *
 * @param {string|object} place "needs", "issues", or a need, to add something it accepts instead.
 */
export function addDocument(data, service, place, name, files) {
  const id = documentIdFor([data, ...files], name);
  const known = files.map((file) => file?.documents?.[id]).find((other) => typeof other === "string" && other);
  if (!data.documents[id]) data.documents[id] = known || name.trim(); // One spelling everywhere.
  if (place === "issues") {
    service.issues = [...new Set([...(service.issues || []), id])];
  } else if (place === "needs") {
    service.needs ??= [];
    if (!service.needs.some((need) => need.document === id)) service.needs.push({ document: id });
  } else {
    place.accepts_instead ??= [];
    if (place.document !== id && !place.accepts_instead.some((option) => option.document === id)) place.accepts_instead.push({ document: id });
  }
  forgetUnused(data);
}

export function removeDocument(data, service, place, index) {
  if (place === "needs" || place === "issues") service[place].splice(index, 1);
  else {
    place.accepts_instead.splice(index, 1);
    if (!place.accepts_instead.length) delete place.accepts_instead;
  }
  forgetUnused(data);
}

/** A document that no service mentions any more leaves the list too. */
function forgetUnused(data) {
  const used = new Set(data.services.flatMap((service) => [
    ...(service.issues || []),
    ...(service.needs || []).flatMap((need) => [need.document, ...(need.accepts_instead || []).map((option) => option.document)]),
  ]));
  for (const id of Object.keys(data.documents)) if (!used.has(id)) delete data.documents[id];
}
