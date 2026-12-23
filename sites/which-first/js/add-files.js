// The ways a file gets into the validator: open, drop, paste, or fetch from an address.
// Files are read in this page and sent nowhere. Only an address the visitor types is contacted.
import { officeName } from "./office-files.js";
import { filesProblem, requiresAddress } from "./validator-text.js";

const FETCH_TIMEOUT = 10000;
const find = (selector) => document.querySelector(selector);
let fetching = null; // The request under way. Anything newer cancels it.

export function problemAt(place, text) {
  find(place).textContent = text;
  find(place).hidden = !text;
  if (place === "#fetch-error") find("#url").setAttribute("aria-invalid", String(!!text));
}

/** Something newer happened, so old problems and a request under way no longer matter. */
export function settle() {
  fetching?.abort();
  problemAt("#fetch-error", "");
  problemAt("#file-error", "");
}

/** @param {function(string[])} addFiles Called with the texts of the visitor's files. */
export function connectInputs(addFiles) {
  find("#fetch-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    fetching?.abort();
    const request = new AbortController();
    fetching = request;
    const button = find("#fetch");
    problemAt("#fetch-error", "");
    try {
      const address = requiresAddress(find("#url").value);
      button.disabled = true;
      const response = await fetch(address, {
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(FETCH_TIMEOUT)]),
      });
      if (response.status === 404) throw new Error("That site has no file at this address. Most sites do not publish one yet. You can describe the office in the form instead.");
      if (!response.ok) throw new Error(`That site refused, with code ${response.status}. You can describe the office in the form instead.`);
      const text = await response.text();
      if (request.signal.aborted) return;
      if (/^\s*</.test(text)) throw new Error("That address is a web page, not a requires.json file. The file is usually at the site's name followed by /requires.json.");
      addFiles([text]);
      find("#url").value = ""; // Ready for the next office.
    } catch (error) {
      if (request.signal.aborted) return; // Something newer is in the editor.
      if (error.name === "TimeoutError") problemAt("#fetch-error", "That site took too long to answer.");
      // The browser gives no reason here. A missing CORS header is the usual one.
      else if (error instanceof TypeError) problemAt("#fetch-error", "The browser could not read that address. Check the spelling. If it is right, the site has to allow it with Access-Control-Allow-Origin: *. You can also download the file and open it here.");
      else problemAt("#fetch-error", error.message);
    } finally {
      if (fetching === request) button.disabled = false;
    }
  });

  async function openFiles(files) {
    if (!files.length) return;
    const problem = filesProblem(files);
    if (problem) {
      problemAt("#file-error", problem);
      return;
    }
    try {
      addFiles(await Promise.all(files.map((file) => file.text())));
    } catch (error) {
      problemAt("#file-error", `The browser could not read that. ${error.message}`); // Such as a folder.
    }
  }
  find("#open-file").addEventListener("click", () => find("#file").click());
  find("#file").addEventListener("change", (event) => {
    openFiles([...event.target.files]);
    event.target.value = ""; // So the same file can be opened again after an edit.
  });

  // The whole page takes the drop. Beside the editor, the browser would leave this page to show the file.
  const hasFiles = (event) => event.dataTransfer?.types.includes("Files");
  const dropping = (on) => document.body.classList.toggle("dropping", on);
  addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return; // Dragging text still works as usual.
    event.preventDefault();
    dropping(true);
  });
  addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) dropping(false); // Left the window, not just one element.
  });
  addEventListener("drop", (event) => {
    dropping(false);
    if (!hasFiles(event)) return;
    event.preventDefault();
    openFiles([...event.dataTransfer.files]);
  });

  // A whole file pasted anywhere is an office. Pasting a few words works as usual.
  document.addEventListener("paste", (event) => {
    if (event.target.closest?.("#assistant-drawer")) return;
    const text = event.clipboardData?.getData("text/plain") || "";
    const source = find("#source");
    const replacesAll = event.target === source && source.selectionEnd - source.selectionStart === source.value.length;
    if (replacesAll || !officeName(text)) return;
    event.preventDefault();
    addFiles([text]);
  });
}
