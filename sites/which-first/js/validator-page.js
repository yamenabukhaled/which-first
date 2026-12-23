// The requires.json validator page. The checks are the same modules the planner uses.
import { PARTNERS } from "../site-config.js";
import { el } from "./dom.js";
import { loopPicture, shortName } from "./graph-scene.js";
import { GraphView } from "./graph-view.js";
import { findFixes, fixedScene } from "./loop-fixes.js";
import { checkText } from "./requires-json/check-text.js";
import { BROKEN_EXAMPLE, filesProblem, joinFiles, readError, requiresAddress, TEMPLATE } from "./validator-text.js";

const FETCH_TIMEOUT = 10000;
const COPIED_TIME = 1800;

const find = (selector) => document.querySelector(selector);
const source = find("#source");
const graphBox = find("#graph");
const spec = find("#spec");
const view = new GraphView(graphBox);
const logoOf = (organization) => PARTNERS.find((partner) => partner.organization === organization)?.logo || "";
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
let timer = 0;

function verdict(mode, title, detail) {
  find("#verdict").dataset.mode = mode;
  find("#result-title").textContent = title;
  find("#result-detail").textContent = detail;
}

// ---- the result
function check() {
  clearTimeout(timer);
  find("#files").replaceChildren();
  find("#loop-choice").replaceChildren();
  find("#loop-words").replaceChildren();
  find("#change").replaceChildren();
  graphBox.hidden = true;
  const empty = !source.value.trim();
  // The specification makes room when there is something to show. Only that moment moves it,
  // so opening it by hand while editing keeps it open.
  if (empty !== (document.body.dataset.result === "empty")) spec.open = empty;
  document.body.dataset.result = empty ? "empty" : "shown";
  if (empty) {
    verdict("stuck", "Ready", "Pick a sample or paste a file. Results appear here.");
    return;
  }
  const { problem, files, graph, loops } = checkText(source.value);
  const wrong = files.reduce((sum, file) => sum + file.errors.length, 0);
  find("#files").classList.toggle("compact", files.length > 1 && !wrong);
  find("#files").replaceChildren(...files.map((file) => fileResult(file, files.length === 1 ? graph : null, files.length > 1)));
  if (problem) {
    verdict("loop", "Cannot be checked", "");
    find("#files").append(el("li", "", {}, [errorList([problem])]));
  } else if (!graph) verdict("loop", count(wrong, "error"), files.length > 1 ? "Loops are searched once every file is valid." : "Fix these fields, then check again.");
  else if (!loops.length) verdict("path", "Valid", files.length > 1 ? `${count(files.length, "file")}, no loops.` : "Ready for the graph.");
  else {
    verdict("loop", loops.length === 1 ? "Circular loop detected" : `${loops.length} circular loops detected`, files.length > 1 ? "Each file is valid on its own. Together, they trap people." : "The file is valid, but its own services wait for each other.");
    showLoop(graph, loops, 0);
  }
}

/** One file: its name, then its errors, or what the planner reads in it when it is alone. */
function fileResult({ name, errors }, graph, listed) {
  const services = graph ? [...graph.services.values()] : [];
  const logo = services.length ? logoOf(services[0].organization.id) : "";
  const title = el("h3", "", {}, [
    ...(logo ? [el("img", "", { src: logo, alt: "", width: 24, height: 24 })] : []),
    name,
    // In a list each file has its own verdict. A file on its own has it in the badge above.
    ...(listed ? [el("small", errors.length ? count(errors.length, "error") : "Valid", { className: errors.length ? "bad" : "good" })] : []),
    ...(graph ? [el("small", `${count(services.length, "service")} · ${count(graph.documents.size, "document")}`)] : []),
  ]);
  return el("li", "", {}, [
    title,
    ...(errors.length ? [errorList(errors)] : []),
    ...services.map((service) => serviceResult(service, graph)),
  ]);
}

function errorList(messages) {
  return el("ul", "", { className: "errors" }, messages.map((message) => {
    const { field, reason } = readError(message);
    return el("li", "", {}, [el("code", field), el("span", reason)]);
  }));
}

/** What goes in and what comes out, as the planner's graph will use it. */
function serviceResult(service, graph) {
  const named = (id) => graph.documents.get(id) || id;
  const inputs = service.needs.map(({ document: id, accepts_instead: instead = [] }) => el("li", named(id), {},
    instead.map((option) => el("span", ` or ${named(option.document)}`))));
  return el("div", "", { className: "service" }, [
    el("h4", service.name),
    el("div", "", { className: "flow" }, [
      el("ul", "", { className: "inputs", ariaLabel: "Needs" }, inputs.length ? inputs : [el("li", "Nothing")]),
      el("span", "→", { ariaHidden: "true" }),
      el("ul", "", { className: "outputs", ariaLabel: "Issues" }, service.issues.map((id) => el("li", named(id)))),
    ]),
  ]);
}

function showLoop(graph, loops, chosen) {
  const { edges, breaks } = loops[chosen];
  // With many loops, offer the first few. Fixing one often fixes others.
  const offered = loops.length > 1 ? loops.slice(0, 12) : [];
  find("#loop-choice").replaceChildren(...offered.map((_, index) => {
    const button = el("button", `Loop ${index + 1}`, { type: "button", className: index === chosen ? "" : "secondary" });
    button.setAttribute("aria-pressed", String(index === chosen));
    button.addEventListener("click", () => {
      showLoop(graph, loops, index);
      find(`#loop-choice button:nth-child(${index + 1})`).focus();
    });
    return button;
  }));

  const picture = loopPicture(graph, edges, logoOf);
  graphBox.hidden = false;
  view.show({ mode: "loop", title: "Circular loop", detail: "", loop: null, broken: [], ...picture });

  showFixes(graph, loops, chosen);
}

/** Offer the rule changes that remove this loop. Each one was tried before it is shown. */
function showFixes(graph, loops, chosen) {
  const files = [JSON.parse(source.value)].flat();
  const named = (id) => shortName(graph.documents.get(id) || id);
  const fixes = findFixes(files, loops[chosen], loops.length).slice(0, 6);
  if (!fixes.length) {
    find("#loop-words").replaceChildren(
      el("h3", "No simple fix"),
      el("p", "One office has to accept another document, one from outside this loop. Add it under accepts_instead."),
    );
    return;
  }
  find("#loop-words").replaceChildren(
    el("h3", fixes.length === 1 ? "One rule change removes it" : `Any one of these ${fixes.length} changes removes it`),
    el("ul", "", { className: "fixes" }, fixes.map((fix) => {
      const button = el("button", "Try it", { type: "button", className: "secondary", ariaLabel: `Try it: ${fix.office.organization.name} asks for ${named(fix.substitute)} first` });
      button.addEventListener("click", () => applyFix(fix, graph, loops[chosen].edges));
      return el("li", "", {}, [
        el("span", "", {}, [el("strong", fix.office.organization.name), ` asks for ${named(fix.substitute)} first`]),
        button,
      ]);
    })),
  );
}

/** Put the changed files in the editor and show what the change did. */
function applyFix(fix, graph, edges) {
  const before = { text: source.value, sample: find('[data-sample][aria-pressed="true"]')?.dataset.sample };
  use(JSON.stringify(fix.files, null, 2));
  if (!fix.loopsLeft) {
    const scene = fixedScene(graph, edges, fix, logoOf);
    // In words too: a phone has no room for the line.
    verdict("path", "Loop removed", `Now there is an order: ${scene.nodes.map((node) => node.title).join(", then ")}.`);
    graphBox.hidden = false;
    view.show(scene);
  }
  const named = (id) => shortName(graph.documents.get(id) || id);
  const undo = el("button", "Undo", { type: "button", className: "secondary" });
  undo.addEventListener("click", () => {
    use(before.text, before.sample);
    find("#verdict").focus({ preventScroll: true });
  });
  const copy = el("button", `Copy ${fix.office.organization.name}'s new file`, { type: "button" });
  copy.addEventListener("click", async () => {
    const label = copy.textContent;
    copy.disabled = true; // The label changes for a moment, so a second click would copy nothing new.
    try {
      await navigator.clipboard.writeText(JSON.stringify(fix.office, null, 2));
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Copying was blocked";
    }
    setTimeout(() => {
      copy.textContent = label;
      copy.disabled = false;
    }, COPIED_TIME);
  });
  find("#change").replaceChildren(
    el("h3", `What changed at ${fix.office.organization.name}`),
    el("div", "", { className: "diff" }, [
      el("code", fix.field),
      el("del", `"${fix.askedFor}"`),
      el("ins", `"${fix.substitute}"`),
    ]),
    el("p", `The two documents trade places. ${named(fix.askedFor)} is still accepted, and no condition is lost.`),
    el("div", "", { className: "row" }, [copy, undo]),
  );
  showResult();
  find("#verdict").focus({ preventScroll: true }); // The pressed button is gone.
}

// ---- ways to fill the editor
let fetching = null; // The request under way. Anything newer cancels it.

/** Put a text in the editor and check it at once. "sample" marks the chip it came from. */
function use(text, sample = "") {
  fetching?.abort();
  source.value = text;
  source.scrollTop = 0;
  markSample(sample);
  fetchProblem("");
  fileProblem("");
  check();
}

function markSample(name) {
  for (const chip of document.querySelectorAll("[data-sample]")) chip.setAttribute("aria-pressed", String(chip.dataset.sample === name));
}

/** On a narrow screen the result is below the editor, so bring it into view. */
function showResult() {
  find("#result").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function fetchProblem(text) {
  find("#fetch-error").textContent = text;
  find("#fetch-error").hidden = !text;
  find("#url").setAttribute("aria-invalid", String(!!text));
}

function fileProblem(text) {
  find("#file-error").textContent = text;
  find("#file-error").hidden = !text;
}

/** The partners' files, from a copy stored with this page: a sample contacts no partner. */
async function partnerFiles() {
  const response = await fetch(new URL("../example-requires.json", import.meta.url));
  if (!response.ok) throw new Error(`The samples answered ${response.status}.`);
  return response.json();
}

async function useSample(name) {
  try {
    if (name === "broken") use(BROKEN_EXAMPLE, name);
    else {
      const files = await partnerFiles();
      use(JSON.stringify(name === "all" ? files : files.find((file) => file.organization.id === name), null, 2), name);
    }
    showResult();
  } catch (error) {
    fetchProblem(`The sample could not be loaded. ${error.message}`);
  }
}
for (const chip of document.querySelectorAll("[data-sample]")) chip.addEventListener("click", () => useSample(chip.dataset.sample));

find("#fetch-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  fetching?.abort();
  const request = new AbortController();
  fetching = request;
  const button = find("#fetch");
  fetchProblem("");
  try {
    const address = requiresAddress(find("#url").value);
    button.disabled = true;
    const response = await fetch(address, {
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(FETCH_TIMEOUT)]),
    });
    if (!response.ok) throw new Error(`That address answered ${response.status}.`);
    const text = await response.text();
    if (request.signal.aborted) return;
    use(text);
    showResult();
  } catch (error) {
    if (request.signal.aborted) return; // Something newer is in the editor.
    if (error.name === "TimeoutError") fetchProblem("That site took too long to answer.");
    // The browser gives no reason here. A missing CORS header is the usual one.
    else if (error instanceof TypeError) fetchProblem("The browser could not read that address. The file must be public and sent with Access-Control-Allow-Origin: *.");
    else fetchProblem(error.message);
  } finally {
    if (fetching === request || !fetching) button.disabled = false;
  }
});

// Files from the visitor's own computer. They are read in this page and sent nowhere.
async function openFiles(files) {
  if (!files.length) return;
  try {
    const problem = filesProblem(files);
    if (problem) throw new Error(problem);
    use(joinFiles(await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() })))));
    showResult();
  } catch (error) {
    fileProblem(error.message);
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
window.addEventListener("dragover", (event) => {
  if (!hasFiles(event)) return; // Dragging text still works as usual.
  event.preventDefault();
  dropping(true);
});
window.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) dropping(false); // Left the window, not just one element.
});
window.addEventListener("drop", (event) => {
  dropping(false);
  if (!hasFiles(event)) return;
  event.preventDefault();
  openFiles([...event.dataTransfer.files]);
});

source.addEventListener("input", () => {
  fetching?.abort();
  fileProblem("");
  markSample("");
  clearTimeout(timer);
  timer = setTimeout(check, 300);
});
find("#validate").addEventListener("click", () => {
  check();
  showResult();
  find("#verdict").focus({ preventScroll: true });
});
find("#clear").addEventListener("click", () => {
  use("");
  source.focus();
});

// ---- the template
let copiedTimer = 0;
find("#copy").addEventListener("click", async () => {
  let copied = true;
  try {
    await navigator.clipboard.writeText(TEMPLATE);
  } catch {
    copied = false;
    getSelection().selectAllChildren(find("#starter")); // Ready for the visitor's own copy key.
  }
  find("#copy").dataset.copied = String(copied);
  find("#copied").textContent = copied ? "Copied" : "Copying was blocked. The template is selected, so you can copy it yourself.";
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => {
    delete find("#copy").dataset.copied;
    find("#copied").textContent = "";
  }, copied ? COPIED_TIME : 6000);
});

find("#starter").textContent = TEMPLATE;
check();
