// The organization's rules, with no page attached. The page, the assistant and the
// confirmation window that other sites open all use this one class.
import { REFERENCE_PREFIX } from "../site-config.js";
import { buildGraph, coverNeeds } from "./requires-json/graph.js";
import { validateRequires } from "./requires-json/validate.js";

export class ServiceDesk {
  /**
   * Read this site's own published requires.json.
   *
   * @return {Promise<ServiceDesk>} The desk.
   */
  static async load() {
    const response = await fetch(new URL("../requires.json", import.meta.url));
    if (!response.ok) throw new Error(`requires.json answered ${response.status}.`);
    return new ServiceDesk(await response.json());
  }

  constructor(file) {
    const errors = validateRequires(file);
    if (errors.length) throw new Error(`requires.json is not valid: ${errors[0]}`);
    this.file = file;
    this.graph = buildGraph([file]);
  }

  serviceIds() {
    return this.file.services.map((service) => service.id);
  }

  service(id) {
    return this.graph.services.get(`${this.file.organization.id}/${id}`);
  }

  /** A document id with its readable name. */
  named(id) {
    return { document: id, name: this.file.documents[id] || id };
  }

  /** The published rules with readable names, as plain JSON. */
  requirements() {
    return {
      organization: this.file.organization.name,
      services: this.file.services.map((service) => ({
        id: service.id,
        name: service.name,
        needs: service.needs.map((need) => ({
          ...this.named(need.document),
          accepts_instead: (need.accepts_instead || []).map((option) => ({
            ...this.named(option.document),
            exception_notes: option.exception_notes || "",
          })),
        })),
        issues: service.issues.map((id) => this.named(id)),
        exception_notes: service.exception_notes || "",
      })),
    };
  }

  /**
   * Check whether a set of documents is enough for a service. Changes nothing.
   *
   * @param {string} serviceId The service.
   * @param {string[]} documents Document ids the visitor would hand over.
   * @return {object} {ok: true, ...what would be used and issued} or {ok: false, reason}.
   */
  check(serviceId, documents) {
    const service = this.service(serviceId);
    if (!service) return { ok: false, field: "service_id", reason: `We have no service called "${serviceId}".` };
    const have = new Set(documents);
    const uses = coverNeeds(service, have);
    if (!uses) {
      const missing = service.needs
        .filter((need) => !coverNeeds({ needs: [need] }, have))
        .map((need) => [need.document, ...(need.accepts_instead || []).map((option) => option.document)]
          .map((id) => this.named(id).name).join(" or "));
      return { ok: false, field: "documents", reason: `${service.name} still needs: ${missing.join("; ")}.`, missing };
    }
    return {
      ok: true,
      service_id: service.id,
      service: service.name,
      uses: uses.map((use) => ({
        ...this.named(use.document),
        instead_of: use.substitute ? this.named(use.askedFor).name : null,
        exception_notes: use.note,
      })),
      issues: service.issues.map((id) => this.named(id)),
    };
  }

  /**
   * Confirm a service. This demo keeps no records: it only makes a receipt.
   *
   * @return {object} The check's result plus a reference, or the check's refusal.
   */
  confirm(serviceId, documents) {
    const checked = this.check(serviceId, documents);
    if (!checked.ok) return checked;
    return { ...checked, reference: ServiceDesk.reference() };
  }

  static reference() {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 characters, none easily confused.
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return `${REFERENCE_PREFIX}-${[...bytes].map((byte) => letters[byte % 32]).join("")}`;
  }
}
