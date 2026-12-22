// Which kinds of document the visitor holds. Saved in this browser only.
const KEY = "which-first.checklist.v1";

export class Checklist {
  constructor(storage) {
    this.storage = storage;
    this.held = new Set(Checklist.read(storage));
  }

  static read(storage) {
    try {
      const saved = JSON.parse(storage.getItem(KEY));
      return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
    } catch {
      return []; // Unreadable or blocked storage: start with an empty checklist.
    }
  }

  /** Add and remove document ids, then save. */
  change({ add = [], remove = [] }) {
    remove.forEach((id) => this.held.delete(id));
    add.forEach((id) => this.held.add(id));
    try {
      this.storage.setItem(KEY, JSON.stringify([...this.held]));
    } catch {
      // Storage is full or blocked. The checklist still works until the page closes.
    }
  }
}
