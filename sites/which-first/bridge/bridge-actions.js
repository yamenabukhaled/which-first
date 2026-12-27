// What Which First? shares with other agent sites: its loop-finder, and nothing else. The
// runtime's bridge page loads this file on our own origin, in a hidden frame on the caller's
// page. There is no page of ours around it, so never import app.js here: the visitor's
// checklist, storage and offices are not for other sites.
import { answerLoops, LIMITS } from "../js/find-loops.js";
import { object, SERVICE, SERVICE_REQUIRED, text } from "../js/office-schema.js";

const documents = (description) => ({ type: "array", items: text("A document's name or id.", 500), description });

export function registerActions(actions) {
  actions.register({
    name: "find_loops",
    // Written for any agent that gets this tool: loop_guide (network-for-other-sites.hocon), and
    // which_first_guide if a site calls our own page's network.
    description: `Find circular paperwork between any offices: each loop, what an office in it accepts instead that opens it, an order of steps when there is one or what is missing, and the documents no office gives. Give the offices' rules in services, or as requires.json texts in files, exactly as you were told them. Never add a rule, and never fill in a gap: ask for it. Use one name for one document everywhere. The answer is computed: report it, never work out loops or order yourself. You can only calculate here: you cannot contact, ask or confirm anything with an office, also not with Palm Bank, BrightGrid or Harbour Lettings. When asked to, say that this works only on the Which First? page. If the request gives no rules, or names only an address, call nothing: say to send, for each office, what it needs, accepts instead and gives. In the answer, name each loop with its offices and documents, every way out with its condition and deadline, the order or what is missing, and the documents no office gives when the summary mentions them. Someone without a substitute stays stuck: never say it frees everyone. Reads nothing but what you send, opens no address and changes nothing. At most ${LIMITS.offices} offices and ${LIMITS.services} services.`,
    effect: "read",
    availability: "bridge",
    // Safe for every site: the answer holds only what the caller sent, worked out.
    callerOrigins: ["*"],
    inputSchema: object({
      // One flat list, because a list of offices that each hold services is nested deeper than
      // the runtime's schemas allow.
      services: {
        type: "array",
        items: object({ office: text("The office's name. Repeat it for each of its services."), ...SERVICE }, ["office", ...SERVICE_REQUIRED]),
        description: "What people get done at each office.",
      },
      files: {
        type: "array",
        items: { type: "string", minLength: 1 },
        description: "Instead of services, or for other offices: the full JSON text of each office's requires.json. Never an address.",
      },
      held: documents("Documents this visitor has, if you were told. Leave out if you were not: the plan then says what it assumes. Give [] only for someone who has nothing."),
      goals: documents("Documents the visitor wants in the end. Leave out for everything these offices give."),
    }, []),
    execute: answerLoops,
  });
}
