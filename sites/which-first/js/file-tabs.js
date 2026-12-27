// The files the visitor added: one tab for each office, and one editor for the chosen tab.
import { el } from "./dom.js";
import { officeName, splitText } from "./office-files.js";

const blank = (text) => !text.trim();

export class FileTabs {
  /**
   * @param {HTMLElement} list The <ul> for the tabs.
   * @param {HTMLTextAreaElement} source The editor.
   * @param {object} on What to call: remove(id) when a cross is pressed, show(text) when
   *   another text is in the editor.
   */
  constructor(list, source, on) {
    this.list = list;
    this.source = source;
    this.on = on;
    this.items = new Map(); // Drawn tabs by entry id, updated in place so they keep focus.
    this.nextId = 2;
    this.entries = [{ id: 1, text: "" }];
    this.chosen = 1;
  }

  /** The entries that hold something, in order: {id, text}. */
  filled() {
    return this.entries.filter((entry) => !blank(entry.text));
  }

  get current() {
    return this.entries.find((entry) => entry.id === this.chosen);
  }

  /** Replace everything. With no texts, one empty file is left to type in. */
  set(texts, chosen = 0) {
    this.entries = (texts.length ? texts : [""]).map((text) => ({ id: this.nextId++, text }));
    this.choose(this.entries[chosen].id);
  }

  /** Put new texts in the same tabs, such as after a rule was changed. */
  update(texts, chosen) {
    const filled = this.filled();
    texts.forEach((text, index) => { filled[index].text = text; });
    this.choose(chosen === undefined ? this.chosen : filled[chosen].id);
  }

  /**
   * Add files. A newer copy of an office's file takes the place of the old one, and an empty
   * tab is used before a new one is made.
   */
  add(texts) {
    for (const text of texts.flatMap(splitText)) {
      const name = officeName(text);
      const place = this.entries.find((entry) => name && sameOffice(entry.text, text))
        || this.entries.find((entry) => blank(entry.text));
      if (place) place.text = text;
      else this.entries.push({ id: this.nextId++, text });
      this.chosen = (place || this.entries.at(-1)).id;
    }
    this.choose(this.chosen);
  }

  addEmpty() {
    const empty = this.entries.find((entry) => blank(entry.text));
    if (!empty) this.entries.push({ id: this.nextId++, text: "" });
    this.choose((empty || this.entries.at(-1)).id);
  }

  remove(id) {
    const at = this.entries.findIndex((entry) => entry.id === id);
    this.entries.splice(at, 1);
    if (!this.entries.length) this.set([]);
    else if (this.chosen === id) this.choose(this.entries[Math.min(at, this.entries.length - 1)].id);
    else this.draw();
  }

  choose(id) {
    this.chosen = id;
    if (this.source.value !== this.current.text) {
      this.source.value = this.current.text;
      this.source.scrollTop = 0;
    }
    this.draw();
    this.on.show(this.current.text);
  }

  /** Take over what was typed. A list of files that was pasted becomes one tab for each. */
  readEditor() {
    this.current.text = this.source.value;
    const parts = splitText(this.source.value);
    if (parts.length < 2) return;
    const at = this.entries.indexOf(this.current);
    this.entries.splice(at, 1, ...parts.map((text) => ({ id: this.nextId++, text })));
    this.choose(this.entries[at].id);
  }

  /** Everything needed to come back to this moment. */
  save() {
    return { entries: this.entries.map((entry) => ({ ...entry })), chosen: this.chosen };
  }

  restore({ entries, chosen }) {
    this.entries = entries.map((entry) => ({ ...entry }));
    this.choose(chosen);
  }

  /** Show each file's name and whether it is valid: {id: {name, errors}}. */
  mark(results) {
    this.results = results;
    this.draw();
  }

  draw() {
    const shown = this.filled().length ? this.entries : [];
    for (const [id, item] of this.items) {
      if (shown.some((entry) => entry.id === id)) continue;
      item.remove();
      this.items.delete(id);
    }
    shown.forEach((entry, index) => {
      let item = this.items.get(entry.id);
      if (!item) {
        const tab = el("button", "", { type: "button", className: "tab" });
        const cross = el("button", "×", { type: "button", className: "tab-close" });
        tab.addEventListener("click", () => this.choose(entry.id));
        cross.addEventListener("click", () => this.on.remove(entry.id));
        item = el("li", "", {}, [tab, cross]);
        this.items.set(entry.id, item);
      }
      const [tab, cross] = item.children;
      const result = this.results?.get(entry.id);
      const name = officeName(entry.text) || (blank(entry.text) ? "New office" : `Office ${index + 1}`);
      if (tab.textContent !== name) tab.textContent = name;
      tab.title = name;
      item.dataset.state = blank(entry.text) || !result ? "" : result.draft ? "" : result.errors.length ? "bad" : "good";
      tab.setAttribute("aria-label", `${name}${item.dataset.state === "bad" ? ", has errors" : item.dataset.state === "good" ? ", valid" : ""}`);
      tab.setAttribute("aria-pressed", String(entry.id === this.chosen));
      cross.setAttribute("aria-label", `Remove ${name}`);
      if (this.list.children[index] !== item) this.list.insertBefore(item, this.list.children[index] || null);
    });
    this.list.parentElement.hidden = !shown.length;
  }
}

/** The same office: the same id and the same name. Two offices that share only an id are an error to show. */
function sameOffice(first, second) {
  try {
    const [a, b] = [first, second].map((text) => JSON.parse(text).organization);
    return a.id === b.id && a.name === b.name;
  } catch {
    return false;
  }
}
