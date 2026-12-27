// Stallwise's page. It calls Which First? directly, with no AI and no key.
import { askWhichFirst } from "./ask-which-first.js";
import { el } from "./dom.js";
import { ActionBridgeClient } from "./runtime/action-transport.js";
import { QUESTIONS } from "./stall-rules.js";

const find = (selector) => document.querySelector(selector);
export const HUB = find("#hub").href.replace(/\/$/, "");
// Which First?'s own page has these. No other site may reach them.
const PRIVATE = ["get_plan", "try_plan", "update_checklist", "get_offices", "save_office", "change_rule"];

export class App {
  /** The question in the box, also for the assistant (site-actions.js). */
  static question() {
    return JSON.parse(find("#question").value);
  }
}

const list = (items) => el("ul", "", {}, items.map((item) => el("li", item)));
const names = (documents) => documents.map(({ name }) => name).join(", ");

/** The answer in plain words. Every fact in it comes from Which First?. */
function show(answer) {
  const parts = [];
  const add = (title, node) => parts.push(el("h3", title), node);
  if (!answer.ok) add("Refused", el("p", answer.reason, { className: "error" }));
  else {
    parts.push(el("p", answer.summary, { className: "lead" }));
    answer.loops.forEach((loop, index) => {
      add(`Loop ${index + 1}`, list(loop.in_words));
      add("What could open it", loop.ways_out.length
        ? list(loop.ways_out.map((way) => `${way.office} accepts ${way.accepts.name} instead of ${way.instead_of.name}. ${way.condition || ""}`))
        : el("p", "Nothing these offices accept today."));
    });
    const { plan } = answer;
    if (plan.steps.length) add("An order that works", el("ol", "", {}, plan.steps.map((step) => el("li", `${step.office}: bring ${names(step.bring) || "nothing"}, get ${names(step.get)}`))));
    if (plan.cannot_reach) add("Out of reach", el("p", names(plan.cannot_reach)));
    if (plan.any_one_of_these_sets_would_unblock?.length) add("Any one of these would help", list(plan.any_one_of_these_sets_would_unblock.map(names)));
    if (answer.documents_no_office_here_gives.length) add("From somewhere else", el("p", names(answer.documents_no_office_here_gives)));
  }
  parts.push(el("details", "", {}, [el("summary", "The whole answer"), el("pre", JSON.stringify(answer, null, 2), { id: "raw" })]));
  find("#answer").replaceChildren(...parts);
}

/** Ask the hub's bridge for its list of actions, then try the private ones anyway. */
async function probe() {
  const results = [];
  for (const name of ["", ...PRIVATE]) {
    const bridge = new ActionBridgeClient(`${HUB}/bridge/action-bridge.html`, "Which First?");
    try {
      await bridge.connect();
      if (!name) results.push(`It offers: ${(await bridge.request("catalog")).map((action) => action.name).join(", ") || "nothing"}`);
      else results.push(`${name}: REACHED ${JSON.stringify(await bridge.request("execute", { name, args: {}, requestId: crypto.randomUUID() }))}`);
    } catch (error) {
      results.push(`${name || "The list"}: refused. ${error.message}`);
    } finally {
      bridge.dispose();
    }
  }
  find("#reach").replaceChildren(list(results));
}

/** Run a click's work, with the button off meanwhile. */
function onClick(selector, work) {
  const button = find(selector);
  button.addEventListener("click", async () => {
    button.disabled = true;
    await work().finally(() => { button.disabled = false; });
  });
}

const choice = find("#example");
choice.append(...Object.keys(QUESTIONS).map((name) => el("option", name)));
const fill = () => { find("#question").value = JSON.stringify(QUESTIONS[choice.value], null, 2); find("#answer").replaceChildren(); };
choice.addEventListener("change", fill);
fill();
onClick("#ask", async () => {
  let question;
  try {
    question = App.question();
  } catch (error) {
    show({ ok: false, reason: `The box does not hold valid JSON, so nothing was sent. ${error.message}` });
    return;
  }
  show(await askWhichFirst(question, HUB));
});
onClick("#probe", probe);
document.body.dataset.ready = "true";
