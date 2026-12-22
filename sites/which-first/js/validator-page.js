// The requires.json validator page. The checks are the same modules the planner uses.
import { PARTNERS } from "../site-config.js";
import { el } from "./dom.js";
import { loopPicture } from "./graph-scene.js";
import { GraphView } from "./graph-view.js";
import { checkText } from "./requires-json/check-text.js";

const STARTER = {
  requires_version: 1,
  organization: { id: "city_library", name: "City Library" },
  documents: {
    photo_id: "Photo ID",
    proof_of_address: "Proof of address",
    school_letter: "Letter from a school",
    library_card: "Library card",
  },
  services: [{
    id: "join",
    name: "Join the library",
    needs: [
      { document: "photo_id" },
      {
        document: "proof_of_address",
        accepts_instead: [{ document: "school_letter", exception_notes: "Dated within the last 3 months." }],
      },
    ],
    issues: ["library_card"],
  }],
};
const STARTER_TEXT = JSON.stringify(STARTER, null, 2);

const find = (selector) => document.querySelector(selector);
const source = find("#source");
const graphBox = find("#graph");
const view = new GraphView(graphBox);
const logoOf = (organization) => PARTNERS.find((partner) => partner.organization === organization)?.logo || "";
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;

function verdict(mode, title, detail) {
  find("#verdict").dataset.mode = mode;
  find("#result-title").textContent = title;
  find("#result-detail").textContent = detail;
}

function check() {
  find("#files").replaceChildren();
  find("#loop-choice").replaceChildren();
  find("#loop-words").replaceChildren();
  graphBox.hidden = true;
  if (!source.value.trim()) {
    verdict("stuck", "Waiting", "Paste some JSON, or load the example.");
    return;
  }
  const { problem, files, graph, loops } = checkText(source.value);
  find("#files").replaceChildren(...files.map(({ name, errors }) => el("li", "", {}, [
    el("strong", errors.length ? "✗ " : "✓ ", { className: errors.length ? "bad" : "good" }),
    `${name}: ${errors.length ? count(errors.length, "problem") : "valid"}`,
    ...(errors.length ? [el("ul", "", {}, errors.map((error) => el("li", error)))] : []),
  ])));
  if (problem) verdict("loop", "Cannot be checked", problem);
  else if (!graph) verdict("loop", "Not valid", "Fix the problems below. Loops are searched once every file is valid.");
  else if (!loops.length) verdict("path", "Valid, no loops", `${count(graph.services.size, "service")} in ${count(files.length, "file")}.`);
  else {
    verdict("loop", loops.length === 1 ? "Circular loop detected" : `${loops.length} circular loops detected`, `The files are valid, but ${loops.length === 1 ? "these services wait" : "some services wait"} for each other.`);
    showLoop(graph, loops, 0);
  }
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

  const office = (key) => graph.services.get(key).organization.name;
  const document = (id) => graph.documents.get(id) || id;
  find("#loop-words").replaceChildren(
    el("h3", "What can break it"),
    breaks.length
      ? el("ul", "", {}, breaks.map((item) => el("li", `${office(item.service)} accepts ${document(item.substitute)} instead of ${document(item.askedFor)}.`)))
      : el("p", "Nothing yet. No service in this loop publishes an accepts_instead for the document it waits for."),
  );
}

function use(text) {
  source.value = text;
  source.scrollTop = 0;
  check();
}

let timer = 0;
source.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(check, 200);
});
find("#clear").addEventListener("click", () => use(""));
find("#use-starter").addEventListener("click", () => use(STARTER_TEXT));
find("#use-example").addEventListener("click", async () => {
  try {
    const response = await fetch(new URL("../example-requires.json", import.meta.url));
    if (!response.ok) throw new Error(`The example answered ${response.status}.`);
    use(await response.text());
  } catch (error) {
    verdict("loop", "Example not loaded", error.message);
  }
});
find("#copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(STARTER_TEXT);
    find("#copied").textContent = "Copied.";
  } catch {
    find("#copied").textContent = "Your browser blocked copying. Select the text instead.";
  }
});

find("#starter").textContent = STARTER_TEXT;
check();
