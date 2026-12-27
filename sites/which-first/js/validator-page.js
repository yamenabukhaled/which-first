// The validator page: offices on the left, as a form or as requires.json, and what they add up to
// on the right. It always answers three questions: what is wrong, where, and what to do next.
import { App } from "../app.js";
import { PARTNERS } from "../site-config.js";
import { connectInputs, settle } from "./add-files.js";
import { el } from "./dom.js";
import { EXAMPLES } from "./examples.js";
import { fixAll, missingAnswers } from "./file-errors.js";
import { FileTabs } from "./file-tabs.js";
import { loopPicture, shortName } from "./graph-scene.js";
import { GraphView } from "./graph-view.js";
import { findFixes, findOpenings, fixedScene, tryDocument } from "./loop-fixes.js";
import { loopSummary } from "./loop-summary.js";
import { describeOffices, officeDetails, planOffice, planRuleChange, summarizeOffices } from "./office-assistant.js";
import { newOffice } from "./office-data.js";
import { checkFiles, describePair, findLookalikes, mergeDocument, officeName, sharedId, visitOrder } from "./office-files.js";
import { OfficeForm } from "./office-form.js";
import { listOutsideDocuments, MAX_LOOPS } from "./requires-json/graph.js";
import { savePicture } from "./save-picture.js";
import { TEMPLATE } from "./validator-text.js";

const SAVED = "which-first.offices.v1";
const COPIED_TIME = 1800;
const TYPING_TIME = 300;

const find = (selector) => document.querySelector(selector);
const source = find("#source");
const graphBox = find("#graph");
const view = new GraphView(graphBox);
const logoOf = (organization) => PARTNERS.find((partner) => partner.organization === organization)?.logo || "";
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
const pretty = (value) => JSON.stringify(value, null, 2);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const names = (graph) => (id) => shortName(graph.documents.get(id) || id);
const list = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const inOrder = (scene) => scene.nodes.map((node) => node.title);

// What the visitor told us, besides the offices themselves.
const differentDocuments = new Set(); // Pairs that are not the same document.
const broughtAlong = new Set(); // Documents people already have, so no office is missing.
let isExample = false;
let wantsForm = true; // The form, unless the visitor picked requires.json.
let result = null;
let timer = 0;
let removing = false;

const tabs = new FileTabs(find("#tabs"), source, { remove: removeOffice, show: () => showEditor() });
const form = new OfficeForm(find("#form"), {
  others: () => tabs.filled().filter((entry) => entry !== tabs.current).map((entry) => parsed(entry.text)).filter(Boolean),
  onChange: (text) => {
    source.value = text;
    if (!removing) forget(); // Going back now would lose what was just typed.
    removing = false;
    edited();
  },
  onRemove: () => {
    remember();
    removing = true;
  },
});

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---- the editor: one office, shown as a form or as its requires.json
function showEditor() {
  const canShow = form.show(tabs.current.text);
  const asForm = wantsForm && canShow;
  find("#form").hidden = !asForm;
  for (const id of ["#code", "#validate", ".spec-card"]) find(id).hidden = asForm;
  document.body.dataset.view = asForm ? "form" : "code";
  find("#view-form").setAttribute("aria-pressed", String(asForm));
  find("#view-code").setAttribute("aria-pressed", String(!asForm));
  find("#view-form").disabled = !canShow;
  find("#view-note").hidden = canShow;
  // The specification helps while someone starts to write a file, and only then.
  const open = !asForm && !tabs.filled().length;
  if (String(open) !== find("#spec").dataset.wanted) {
    find("#spec").open = open;
    find("#spec").dataset.wanted = String(open);
  }
}

for (const [id, asForm] of [["#view-form", true], ["#view-code", false]]) {
  find(id).addEventListener("click", () => {
    wantsForm = asForm;
    showEditor();
    save();
  });
}

function verdict(mode, title, detail) {
  find("#verdict").dataset.mode = mode;
  find("#result-title").textContent = title;
  find("#result-detail").textContent = detail;
  find("#see-result").dataset.mode = mode;
  find("#see-result strong").textContent = title;
}

// ---- the result
function check() {
  clearTimeout(timer);
  for (const id of ["#files", "#loop-choice", "#loop-words", "#names", "#change"]) find(id).replaceChildren();
  graphBox.hidden = true;
  const entries = tabs.filled();
  const empty = !entries.length;
  find("#example-tag").hidden = !isExample || empty;
  find("#start").hidden = !empty;
  for (const id of ["#download", "#clear"]) find(id).hidden = empty;
  document.body.dataset.result = empty ? "empty" : "shown";
  result = checkFiles(entries.map((entry) => entry.text));
  tabs.mark(new Map(entries.map((entry, index) => [entry.id, result.files[index]])));
  showEditor();
  save();
  if (empty) {
    verdict("stuck", "Ready", "Start with one office. No account needed.");
    return;
  }

  const { files, used, problem, graph, loops } = result;
  const wrong = files.reduce((sum, file) => sum + (file.draft ? 0 : file.errors.length), 0);
  if (wrong) {
    showMistakes(files, wrong);
    return;
  }
  const drafts = files.flatMap((file, index) => (file.draft ? [{ ...file, index }] : []));
  const valid = used.map((index) => files[index].file);
  if (problem) {
    showSharedId(valid, problem);
    return;
  }
  const several = valid.length > 1;
  const pairs = several ? findLookalikes(valid, graph).filter((pair) => !differentDocuments.has(`${pair.from} ${pair.to}`)) : [];
  if (loops.length) {
    showLoop(valid, graph, loops, 0);
    showDrafts(drafts);
    if (several) showPairs(valid, pairs);
    return;
  }
  if (drafts.length) {
    verdict("stuck", "Almost there", `Still needed: ${list(missingAnswers(drafts[0].errors)) || "a few answers"}.`);
    showDrafts(drafts);
    return;
  }
  const open = listOutsideDocuments(graph).filter((id) => !broughtAlong.has(id));
  if (pairs.length) {
    verdict("stuck", "One question first", "No loop so far, but a document may have two names here.");
    showPairs(valid, pairs);
    return;
  }
  if (!several) {
    verdict("path", "Valid", open.length ? "This office is complete. Now follow its paperwork." : "This office is complete. Add another one to compare.");
  } else if (open.length) {
    verdict("stuck", "No loop so far", `${count(open.length, "document")} could still hide one.`);
  } else {
    const order = visitOrder(graph);
    verdict("path", "No loops", order ? `This order works: ${[...new Set(order.map((service) => service.organization.name))].join(", then ")}.` : `${count(valid.length, "office")} checked.`);
  }
  showOutside(valid, graph, open);
  if (!several) find("#files").replaceChildren(validFile(valid[0], graph));
}

/** Half-filled offices are left out of the check, so say which and what they need. */
function showDrafts(drafts) {
  find("#files").replaceChildren(...drafts.map(({ name, errors, index }) => {
    const go = el("button", "Finish it", { type: "button", className: "secondary" });
    go.addEventListener("click", () => {
      wantsForm = true;
      tabs.choose(tabs.filled()[index].id);
      form.focus(errors.find(({ field }) => /name$|issues$/.test(field))?.field);
    });
    return el("li", "", { className: "ask" }, [
      el("span", "", {}, [el("strong", name || "The new office"), ` needs ${list(missingAnswers(errors)) || "a few answers"}`]),
      go,
    ]);
  }));
}

// ---- mistakes: what, where, and a repair when there is only one
function showMistakes(files, wrong) {
  const texts = tabs.filled().map((entry) => entry.text);
  const fixed = texts.map((text, index) => (files[index].draft ? text : fixAll(text)));
  const left = checkFiles(fixed).files.reduce((sum, file) => sum + (file.draft ? 0 : file.errors.length), 0);
  const solved = wrong - left;
  verdict("loop", count(wrong, "error"), solved > 0 ? `${solved === wrong ? (wrong === 1 ? "It" : "All of them") : solved} can be fixed for you.` : wrong > 1 ? "Press one to go to it." : files.some((file) => file.errors[0]?.fix) ? "It can be fixed for you." : "Press it to see where.");
  if (fixed.some((text, index) => text !== texts[index])) {
    const all = el("button", wrong === 1 ? "Fix it for me" : solved > 0 && solved < wrong ? `Fix ${solved} for me` : "Fix them for me", { type: "button" });
    all.addEventListener("click", () => putTexts(fixed));
    find("#files").append(el("li", "", { className: "row" }, [all]));
  }
  find("#files").append(...files.flatMap((file, index) => (file.errors.length && !file.draft ? [brokenFile(file, index)] : [])));
}

function brokenFile({ name, errors }, index) {
  return el("li", "", {}, [
    el("h3", name || (tabs.filled().length > 1 ? `Office ${index + 1}` : "This file")),
    el("ul", "", { className: "errors" }, errors.map((error) => {
      const go = el("button", "", { type: "button", className: "error-text", title: "Show me where" }, [
        el("strong", error.label),
        el("span", error.reason),
        el("code", [error.field === "file" ? "" : error.field, error.line ? `line ${error.line}` : ""].filter(Boolean).join(" · ")),
      ]);
      go.addEventListener("click", () => goTo(index, error));
      const fix = error.fix && el("button", error.fixLabel, { type: "button", className: "secondary" });
      fix?.addEventListener("click", () => putTexts(tabs.filled().map((entry, at) => (at === index ? error.fix : entry.text)), index));
      const start = error.field === "file" && !error.fix && el("button", "Use the form instead", { type: "button", className: "secondary" });
      start && start.addEventListener("click", () => {
        remember();
        wantsForm = true;
        tabs.choose(tabs.filled()[index].id);
        tabs.current.text = "";
        tabs.choose(tabs.chosen);
        check();
        form.focus();
      });
      return el("li", "", {}, [go, ...[fix, start].filter(Boolean)]);
    })),
  ]);
}

/** Open the office and put the cursor on the mistake: in the form when it is there, else in the text. */
function goTo(index, { field, line }) {
  tabs.choose(tabs.filled()[index].id);
  if (!find("#form").hidden && form.focus(field)) return;
  wantsForm = false;
  showEditor();
  const lines = source.value.split("\n");
  const start = lines.slice(0, Math.max(0, line - 1)).join("\n").length + (line > 1 ? 1 : 0);
  source.focus();
  source.setSelectionRange(start, start + (lines[Math.max(0, line - 1)] || "").length);
  source.scrollTop = Math.max(0, line - 4) * parseFloat(getComputedStyle(source).lineHeight);
}

function showSharedId(files, problem) {
  const pair = sharedId(files);
  if (!pair) {
    verdict("loop", "Cannot be used together", problem);
    return;
  }
  const [first, second] = pair.map((index) => files[index]);
  verdict("loop", "Two offices share one id", `${first.organization.name} and ${second.organization.name} both use "${second.organization.id}", so they cannot be told apart.`);
  const button = el("button", `Give ${second.organization.name} its own id`, { type: "button" });
  button.addEventListener("click", () => {
    const changed = structuredClone(files);
    const taken = files.map((file) => file.organization.id);
    let n = 2;
    while (taken.includes(`${second.organization.id}_${n}`)) n += 1;
    changed[pair[1]].organization.id = `${second.organization.id}_${n}`;
    putFiles(files, changed);
  });
  find("#files").replaceChildren(el("li", "", { className: "row" }, [button]));
}

/** One valid file, as the planner reads it. Hidden beside the form, which shows the same. */
function validFile(file, graph) {
  const services = [...graph.services.values()];
  const logo = logoOf(file.organization.id);
  return el("li", "", { className: "as-read" }, [
    el("h3", "", {}, [
      ...(logo ? [el("img", "", { src: logo, alt: "", width: 24, height: 24 })] : []),
      file.organization.name,
      el("small", `${count(services.length, "service")} · ${count(graph.documents.size, "document")}`),
    ]),
    ...services.map((service) => serviceResult(service, graph)),
  ]);
}

/** What goes in and what comes out, as the planner's graph will use it. */
function serviceResult(service, graph) {
  const named = (id) => graph.documents.get(id) || id;
  const inputs = service.needs.map(({ document: id, accepts_instead: instead = [] }) => el("li", named(id), {},
    instead.map((option) => el("span", ` or ${named(option.document)}${option.owed_within_days ? ` for ${option.owed_within_days} days` : ""}`))));
  return el("div", "", { className: "service" }, [
    el("h4", service.name),
    el("div", "", { className: "flow" }, [
      el("ul", "", { className: "inputs", ariaLabel: "Needs" }, inputs.length ? inputs : [el("li", "Nothing")]),
      el("span", "→", { ariaHidden: "true" }),
      el("ul", "", { className: "outputs", ariaLabel: "Issues" }, service.issues.map((id) => el("li", named(id)))),
    ]),
  ]);
}

// ---- one document, two names
/** Ask about names that sound alike. Offices only connect when they use one id. */
function showPairs(files, pairs) {
  for (const pair of pairs) {
    const yes = el("button", "Same document", { type: "button", className: "secondary" });
    const no = el("button", "Different", { type: "button", className: "quiet" });
    yes.addEventListener("click", () => useOneName(files, pair));
    no.addEventListener("click", () => {
      differentDocuments.add(`${pair.from} ${pair.to}`);
      check();
      focusVerdict();
    });
    find("#names").append(el("div", "", { className: "question", role: "group", ariaLabel: `Is ${pair.fromName} the same as ${pair.toName}?` }, [
      el("p", "", {}, ["Is ", el("strong", pair.fromName), " the same as ", el("strong", pair.toName), "?"]),
      el("p", `${list(pair.neededBy)} ${pair.neededBy.length > 1 ? "ask" : "asks"} for the first. ${pair.issuedBy} gives out the second.`, { className: "note" }),
      el("div", "", { className: "row" }, [yes, no]),
    ]));
  }
}

/**
 * Follow the paperwork: a document that no office here gives out comes from somewhere. Each
 * answer either adds the next office or closes the question, so the way on is always clear.
 */
function showOutside(files, graph, open) {
  const box = find("#names");
  const answered = listOutsideDocuments(graph).filter((id) => broughtAlong.has(id));
  if (open.length) {
    const all = el("button", "They have all of these", { type: "button", className: "quiet" });
    all.addEventListener("click", () => {
      open.forEach((id) => broughtAlong.add(id));
      check();
      focusVerdict();
    });
    box.append(
      el("div", "", { className: "words-head" }, [el("h3", "Where do people get these?"), ...(open.length > 2 ? [all] : [])]),
      el("p", "If another office gives it out, add that office. That is how a loop shows up.", { className: "note" }),
      el("ul", "", { className: "asks" }, open.map((id) => {
        const name = graph.documents.get(id);
        const add = el("button", "Add that office", { type: "button", className: "secondary", ariaLabel: `Add the office that gives out ${name}` });
        const have = el("button", "They have it", { type: "button", className: "quiet", ariaLabel: `People already have ${name}` });
        add.addEventListener("click", () => addOffice([name], files));
        have.addEventListener("click", () => {
          broughtAlong.add(id);
          check();
          (find("#names .asks .quiet") || find("#verdict")).focus({ preventScroll: true });
        });
        return el("li", "", { className: "ask" }, [el("strong", name), have, add]);
      })),
    );
  }
  if (answered.length) {
    const change = el("button", "Change", { type: "button", className: "quiet" });
    change.addEventListener("click", () => {
      answered.forEach((id) => broughtAlong.delete(id));
      check();
      focusVerdict();
    });
    box.append(el("p", "", { className: "answered" }, [`People already have: ${list(answered.map((id) => graph.documents.get(id)))}.`, change]));
  }
  if (files.length > 1 && open.length) box.append(linkForm(files, graph, open));
}

/** For names that share no word, such as "Lease" and "Tenancy agreement". */
function linkForm(files, graph, outside) {
  const choice = (label, ids) => el("select", "", { ariaLabel: label }, ids.map((id) => el("option", graph.documents.get(id), { value: id })));
  const from = choice("Document with no known source", outside);
  const to = choice("Document given out here", [...graph.issuers.keys()]);
  const problem = el("p", "", { className: "error", hidden: true });
  problem.setAttribute("role", "alert");
  const box = el("form", "", { className: "link-names" }, [from, el("span", "is the same as"), to, el("button", "Connect", { type: "submit", className: "secondary" }), problem]);
  box.addEventListener("submit", (event) => {
    event.preventDefault();
    if (useOneName(files, describePair(files, graph, from.value, to.value))) return;
    problem.textContent = "One office asks for both, so they cannot be the same document.";
    problem.hidden = false;
  });
  return el("details", "", { className: "more" }, [el("summary", "It is here already, under another name"), box]);
}

function useOneName(files, pair) {
  const merged = mergeDocument(files, pair.from, pair.to);
  if (merged) putFiles(files, merged);
  return Boolean(merged);
}

// ---- putting changed offices back in their tabs
/** Replace the text of every office, with one step back. */
function putTexts(texts, chosen) {
  remember();
  tabs.update(texts, chosen);
  check();
  showResult();
  focusVerdict();
}

/** The same for the checked files only. An office that did not change keeps its text as it was. */
function putFiles(before, after, chosen) {
  const texts = tabs.filled().map((entry) => entry.text);
  result.used.forEach((place, index) => {
    if (!same(before[index], after[index])) texts[place] = pretty(after[index]);
  });
  putTexts(texts, chosen === undefined ? undefined : result.used[chosen]);
}

// ---- loops, and what would open them
function showLoop(files, graph, loops, chosen) {
  const { edges } = loops[chosen];
  // With many loops, offer the first few. Fixing one often fixes others.
  const offered = loops.length > 1 ? loops.slice(0, 12) : [];
  find("#loop-choice").replaceChildren(...offered.map((_, index) => {
    const button = el("button", `Loop ${index + 1}`, { type: "button", className: index === chosen ? "" : "secondary" });
    button.setAttribute("aria-pressed", String(index === chosen));
    button.addEventListener("click", () => {
      showLoop(files, graph, loops, index);
      find(`#loop-choice button:nth-child(${index + 1})`).focus();
    });
    return button;
  }));
  const scene = { mode: "loop", title: "Circular loop", detail: "", loop: null, broken: [], ...loopPicture(graph, edges, logoOf) };
  graphBox.hidden = false;
  view.show(scene);

  const fixes = findFixes(files, loops[chosen], loops.length).slice(0, 6);
  sayLoop(files, graph, loops, chosen, fixes);
  const tryIt = (fix) => applyFix(files, fix, graph, edges);
  find("#loop-words").replaceChildren(
    el("div", "", { className: "words-head" }, [
      el("h3", fixes.length ? "Who can go first today" : "What could one office accept instead?"),
      el("div", "", {}, [pictureButton(scene, "quiet"), copyButton("Copy summary", () => loopSummary(graph, edges, { fixes }), "quiet")]),
    ]),
    ...(fixes.length ? [] : [el("p", "Name something people can get from outside this loop. One office is enough.", { className: "note" })]),
    el("ul", "", { className: "fixes" }, fixes.length
      ? fixes.map((fix) => wayOutRow(fix, graph, () => (fix.loopsLeft ? tryIt(fix) : showWayOut(files, fix, graph, edges))))
      : findOpenings(graph, loops[chosen]).slice(0, 6).map((opening) => openingRow(opening, files, graph, loops.length, tryIt))),
    ...(fixes.length ? [el("p", "Someone who has none of these documents is still stuck.", { className: "note after" })] : []),
  );
}

/**
 * The headline of a loop. An office that already accepts something else leaves people a way
 * out, so the page must not say that everyone is trapped.
 */
function sayLoop(files, graph, loops, chosen, fixes) {
  const several = loops.length > 1;
  const documents = [...new Set(fixes.map((fix) => names(graph)(fix.substitute)))];
  let detail = files.length > 1 ? "Each office makes sense on its own. Together, they trap people." : "This office's own services wait for each other.";
  if (fixes.length) {
    const what = documents.length > 3 ? `one of ${documents.length} other documents` : documents.join(" or ");
    detail = `${several ? `Loop ${chosen + 1} already has` : "There is already"} a way out: ${what}.`;
  }
  verdict("loop", several ? `${loops.length}${loops.length >= MAX_LOOPS ? "+" : ""} circular loops detected` : "Circular loop detected", detail);
}

/** A way out that exists today: the office accepts something from outside the loop. */
function wayOutRow(fix, graph, press) {
  const { name } = fix.office.organization;
  const named = names(graph);
  const text = ` accepts ${named(fix.substitute)} instead of ${named(fix.askedFor)}`;
  const label = fix.loopsLeft ? "Ask for it first" : "See the order"; // With another loop left, there is no order yet.
  const button = el("button", label, { type: "button", className: "secondary", ariaLabel: `${label}: ${name}${text}` });
  button.addEventListener("click", press);
  return el("li", "", {}, [el("span", "", {}, [el("strong", name), text, ...(fix.condition ? [el("small", fix.condition)] : [])]), button]);
}

/** The order for people who use a way out that exists today. It changes no office's rules. */
function showWayOut(files, fix, graph, edges) {
  const { name } = fix.office.organization;
  const [first, second] = [fix.substitute, fix.askedFor].map(names(graph));
  const scene = fixedScene(graph, edges, fix, logoOf);
  verdict("path", "A way out", `People who have ${first} can go in this order: ${inOrder(scene).join(", then ")}.`);
  for (const id of ["#names", "#files", "#loop-choice", "#loop-words"]) find(id).replaceChildren();
  view.show(scene);
  const ask = el("button", "Ask for it first", { type: "button", className: "secondary" });
  ask.addEventListener("click", () => applyFix(files, fix, graph, edges));
  const back = el("button", "Back", { type: "button", className: "secondary" });
  back.addEventListener("click", () => {
    check();
    focusVerdict();
  });
  find("#change").replaceChildren(
    el("h3", "No rule has to change"),
    el("p", `${name} asks for ${second} and already accepts ${first}. If it asked for ${first} first, nobody would miss the way out.`),
    el("div", "", { className: "row" }, [
      copyButton("Copy summary", () => loopSummary(graph, edges, { fix, order: inOrder(scene) })),
      pictureButton(scene, "secondary"),
      ask,
      back,
    ]),
  );
  showResult();
  focusVerdict();
}

/** No office accepts anything that helps, so the visitor names what one of them might. */
function openingRow(opening, files, graph, loopCount, tryIt) {
  const askedFor = names(graph)(opening.askedFor);
  const input = el("input", "", { type: "text", value: opening.ideas[0] || "", placeholder: "Name a document", maxLength: 80, autocomplete: "off", ariaLabel: `What ${opening.office} could accept instead of ${askedFor}` });
  const problem = el("p", "", { className: "error", hidden: true });
  problem.setAttribute("role", "alert");
  const row = el("form", "", {}, [
    el("span", "", {}, [el("strong", opening.office), ` instead of ${askedFor}`]),
    input,
    el("button", "Try it", { type: "submit", className: "secondary", ariaLabel: `Try it at ${opening.office}` }),
    problem,
  ]);
  row.addEventListener("submit", (event) => {
    event.preventDefault();
    const fix = input.value.trim() ? tryDocument(files, opening, input.value, loopCount) : null;
    if (fix) {
      tryIt(fix);
      return;
    }
    problem.textContent = input.value.trim() ? "That comes from inside the same loop. Try a document from somewhere else." : "Name a document people could bring instead.";
    problem.hidden = false;
    input.focus();
  });
  return el("li", "", {}, [row]);
}

/**
 * Put the changed office in its tab and show what the change did. Either the office accepts
 * the document already and now asks for it first, or it is a new rule (fix.isNew).
 */
function applyFix(files, fix, graph, edges) {
  const at = files.findIndex((file) => file.services.some((service) => `${file.organization.id}/${service.id}` === fix.service));
  putFiles(files, files.map((file, index) => (index === at ? fix.office : file)), at);
  const { name } = fix.office.organization;
  const scene = fixedScene(graph, edges, fix, logoOf);
  if (!fix.loopsLeft) {
    // In words too: a phone has no room for the line.
    const first = shortName(fix.office.documents[fix.substitute]);
    verdict("path", "Loop removed", `${fix.isNew ? `If ${name} accepts ${first}, people who have it` : `People who have ${first}`} can go in this order: ${inOrder(scene).join(", then ")}.`);
    for (const id of ["#names", "#files"]) find(id).replaceChildren();
    graphBox.hidden = false;
    view.show(scene);
  }
  const undo = el("button", "Undo", { type: "button", className: "secondary" });
  undo.addEventListener("click", goBack);
  find("#undo").hidden = true; // This one is closer.
  const named = (id) => shortName(fix.office.documents[id]);
  find("#change").replaceChildren(
    el("h3", `What changed at ${name}`),
    el("div", "", { className: "diff" }, [el("del", `Asks for ${named(fix.askedFor)}`), el("ins", `Asks for ${named(fix.substitute)}, or ${named(fix.askedFor)}`)]),
    el("p", `Nobody loses an option. It is only a suggestion until ${name} agrees, so send it to them.`),
    el("div", "", { className: "row" }, [
      copyButton("Copy summary", () => loopSummary(graph, edges, { fix, order: fix.loopsLeft ? [] : inOrder(scene) })),
      ...(fix.loopsLeft ? [] : [pictureButton(scene, "secondary")]),
      downloadButton("Download new file", () => pretty(fix.office)),
      undo,
    ]),
  );
}

const copyButton = (label, text, className = "") => sayingButton(label, "Copied", () => navigator.clipboard.writeText(text()), className);

/** Save the picture on screen, with the headline above it, so it makes sense in an email. */
function pictureButton(scene, className) {
  return sayingButton("Save picture", "Saved", () => savePicture(scene, {
    title: find("#result-title").textContent,
    detail: find("#result-detail").textContent,
    name: scene.mode === "loop" ? "paperwork-loop.png" : "paperwork-order.png",
  }), className);
}

/** A button that does something and says so for a moment, without changing its width. */
function sayingButton(label, done, act, className) {
  const button = el("button", label, { type: "button", className });
  button.addEventListener("click", async () => {
    if (button.dataset.busy) return;
    button.dataset.busy = "true";
    button.style.minWidth = `${button.offsetWidth}px`;
    try {
      await act();
      button.textContent = done;
    } catch {
      button.textContent = "Blocked by browser";
    }
    setTimeout(() => {
      button.textContent = label;
      delete button.dataset.busy;
    }, COPIED_TIME);
  });
  return button;
}

/** Save one office's requires.json to the visitor's computer. */
function download(text) {
  const id = parsed(text)?.organization?.id;
  const link = el("a", "", { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: `${typeof id === "string" && id ? `${id}-` : ""}requires.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function downloadButton(label, text) {
  const button = el("button", label, { type: "button", className: "secondary" });
  button.addEventListener("click", () => download(text()));
  return button;
}

/** On a narrow screen the result is below the editor, so bring it into view. If it is in view, nothing moves. */
function showResult() {
  const { top, bottom } = find("#verdict").getBoundingClientRect();
  if (top >= find(".site-header").offsetHeight && bottom <= innerHeight) return;
  find("#result").scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
/** Not while the assistant's drawer is open: the visitor is typing there. */
function focusVerdict() {
  if (find("#assistant-drawer").inert) find("#verdict").focus({ preventScroll: true });
}

// There, a bar at the bottom says what was found for as long as the result is out of sight.
new IntersectionObserver(([entry]) => { document.body.dataset.resultSeen = String(entry.isIntersecting); }).observe(find("#verdict"));
find("#see-result").addEventListener("click", () => {
  showResult();
  focusVerdict();
});

// ---- kept in this browser, so a reload loses nothing
function save() {
  try {
    if (!tabs.filled().length) {
      localStorage.removeItem(SAVED);
      return;
    }
    localStorage.setItem(SAVED, JSON.stringify({
      texts: tabs.filled().map((entry) => entry.text),
      chosen: Math.max(0, tabs.filled().indexOf(tabs.current)),
      isExample,
      wantsForm,
      different: [...differentDocuments],
      brought: [...broughtAlong],
    }));
  } catch {
    // Storage is full or blocked. Everything still works until the page closes.
  }
}

function openSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED));
    if (!saved?.texts?.length || !saved.texts.every((text) => typeof text === "string")) return;
    isExample = saved.isExample === true;
    wantsForm = saved.wantsForm !== false;
    saved.different.forEach((pair) => differentDocuments.add(pair));
    saved.brought.forEach((id) => broughtAlong.add(id));
    tabs.set(saved.texts, saved.texts[saved.chosen] === undefined ? 0 : saved.chosen);
  } catch {
    // Unreadable: start empty.
  }
}

// ---- one step back, for everything that replaces or removes something
let previous = null;

function remember() {
  previous = { tabs: tabs.save(), isExample, different: [...differentDocuments], brought: [...broughtAlong] };
  find("#undo").hidden = false;
}

function forget() {
  previous = null;
  find("#undo").hidden = true;
}

function forgetAnswers() {
  differentDocuments.clear();
  broughtAlong.clear();
}

function goBack() {
  const { tabs: saved, different, brought } = previous;
  isExample = previous.isExample;
  forgetAnswers();
  different.forEach((pair) => differentDocuments.add(pair));
  brought.forEach((id) => broughtAlong.add(id));
  tabs.restore(saved);
  forget();
  check();
  focusVerdict();
}
find("#undo").addEventListener("click", goBack);

// ---- adding, changing and removing offices
/** Add the visitor's own files. An example makes room for them. */
function addFiles(texts) {
  settle();
  if (isExample) {
    tabs.set([]);
    forgetAnswers();
  }
  isExample = false;
  forget();
  tabs.add(texts);
  check();
  showResult();
}
connectInputs(addFiles);

/** Start a new office in the form. "issues" are documents it is known to give out. */
function addOffice(issues = [], files = []) {
  remember();
  if (issues.length) tabs.add([pretty(newOffice(files, issues))]);
  else tabs.addEmpty();
  if (issues.length) wantsForm = true;
  check();
  if (find("#form").hidden) source.focus();
  else form.focus();
}

function removeOffice(id) {
  remember();
  tabs.remove(id);
  check();
  focusVerdict();
}

/** Something was typed, in the form or in the text. */
function edited() {
  settle();
  isExample = false; // An edited example is the visitor's own.
  tabs.readEditor();
  clearTimeout(timer);
  timer = setTimeout(check, TYPING_TIME);
}
source.addEventListener("input", () => {
  forget();
  edited();
});
find("#add-file").addEventListener("click", () => addOffice());
find("#validate").addEventListener("click", () => {
  check();
  showResult();
  if (tabs.filled().length) focusVerdict();
  else source.focus();
});
find("#download").addEventListener("click", () => download(tabs.current.text));
find("#clear").addEventListener("click", () => {
  settle();
  if (tabs.filled().length) remember();
  isExample = false;
  forgetAnswers();
  find("#url").value = "";
  tabs.set([]);
  check();
  if (find("#form").hidden) source.focus();
  else form.focus();
});

for (const button of document.querySelectorAll("[data-example]")) {
  button.addEventListener("click", () => {
    if (find("#examples").matches(":popover-open")) find("#examples").hidePopover();
    settle();
    if (!isExample && tabs.filled().length) remember(); // The visitor's own offices can come back.
    else if (!isExample) forget();
    isExample = true;
    forgetAnswers();
    find("#url").value = "";
    tabs.set(EXAMPLES[button.dataset.example]);
    check();
    showResult();
  });
}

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

// ---- the assistant
// site-actions.js offers these to the agents. A change uses the same functions as the page's own
// buttons, so it shows the same result and has the same Undo.
const officeTexts = () => tabs.filled().map((entry) => entry.text);

/** The visitor's own office makes room for itself, as an opened file does. */
function officePlan(args) {
  const plan = planOffice(officeTexts(), args);
  if (!plan.ok || !isExample || plan.index >= 0) return { ...plan, closesExample: false };
  return { ...planOffice([], args), closesExample: true };
}

App.validator = {
  summary: () => summarizeOffices(officeTexts()),
  describe: () => describeOffices(officeTexts(), { isExample, different: differentDocuments, brought: broughtAlong }),
  /** What saving would do: readable details for the dialog, or {refusal}. */
  reviewOffice(args) {
    const plan = officePlan(args);
    if (!plan.ok) return { refusal: plan.reason };
    return { ...officeDetails(plan), ...(plan.closesExample && { "The example": "Closes to make room. Undo brings it back." }) };
  },
  saveOffice(args) {
    const plan = officePlan(args);
    if (!plan.ok) return plan;
    settle();
    wantsForm = true;
    if (plan.index >= 0) {
      isExample = false; // An edited example is the visitor's own.
      putTexts(officeTexts().map((text, index) => (index === plan.index ? plan.text : text)), plan.index);
    } else {
      remember();
      if (plan.closesExample) {
        tabs.set([]);
        forgetAnswers();
      }
      isExample = false;
      tabs.add([plan.text]);
      check();
      showResult();
    }
    return { ok: true, ...this.describe() };
  },
  reviewRule(args) {
    const plan = planRuleChange(officeTexts(), args);
    if (!plan.ok) return { refusal: plan.reason };
    const { fix, isNew } = plan;
    const named = (id) => fix.office.documents[id];
    return {
      Office: fix.office.organization.name,
      "Asks first for": named(fix.substitute) + (isNew ? " (it does not accept this today)" : ""),
      "Still accepts": named(fix.askedFor),
      Result: fix.loopsLeft ? `${count(fix.loopsLeft, "loop")} left` : "The loop opens",
    };
  },
  changeRule(args) {
    const plan = planRuleChange(officeTexts(), args);
    if (!plan.ok) return plan;
    applyFix(plan.files, plan.fix, plan.graph, plan.edges);
    return { ok: true, note: "A suggestion until the office agrees. The visitor can copy a summary on the page.", ...this.describe() };
  },
};

find("#starter").textContent = TEMPLATE;
openSaved();
check();
