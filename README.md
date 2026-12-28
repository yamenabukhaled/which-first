# Which First?

The bank wants a utility bill. The utility wants a signed lease. The landlord wants a bank
account. **Which First?** finds the loop, finds the one exception that breaks it, and gives
you the order to do things in.

**Try it live: [which-first.pages.dev](https://which-first.pages.dev)**. Nothing to install, and no AI key needed.

Four independent open agentic websites work together. Every company, document and rule in the
demo is made up. Nothing is legal, visa or financial advice.

| Live site | Its job |
| --- | --- |
| [Which First?](https://which-first.pages.dev) (hub) | Keeps your checklist in your browser, finds loops, works out the order |
| [Palm Bank](https://which-first-palm-bank.pages.dev) | Opens an account |
| [BrightGrid Utilities](https://which-first-brightgrid.pages.dev) | Starts electricity and water |
| [Harbour Lettings](https://which-first-harbour.pages.dev) | Reserves a home, signs the lease |

There is no backend, database or package to install. Everything runs in the browser. The sites load
their fonts from Fontshare and Google Fonts, and fall back to system fonts without them.

## This happens in real life

In Pennsylvania, two state offices ask for each other's document:

![PennDOT gives a government photo ID, which PA Vital Records asks for. PA Vital Records gives a birth certificate, which PennDOT asks for.](docs/images/pennsylvania-loop.png)

- For a first photo ID, PennDOT asks US citizens for a
  [birth certificate, or one of three alternatives](https://www.pa.gov/content/dam/copapwp-pagov/en/penndot/documents/public/dvspubsforms/bdl/bdl-form/dl-54a.pdf)
  such as a valid US passport.
- For a birth certificate, the Department of Health asks for a
  [government photo ID](https://www.pa.gov/agencies/health/programs/vital-records/acceptable-id).

The way out is further down that second page. Someone with no photo ID can bring two documents that show
their name and current mailing address, such as a pay stub, a utility bill or a lease. With those, there is an order:

![First PA Vital Records, for a birth certificate. Then PennDOT, for a photo ID card.](docs/images/pennsylvania-order.png)

Both pictures were saved from this project's [validator page](https://which-first.pages.dev/validator.html), with those rules
typed into its form. It says that a way out exists already, and for whom:

![The validator page: the form for PA Vital Records on the left. On the right, the loop, who can go first today, and "Someone who has none of these documents is still stuck."](docs/images/pennsylvania-validator.png)

It matters because an ID can be needed for a job, a home and benefits. The US Government Accountability Office
[reported in 2024](https://www.gao.gov/products/gao-24-105435) that people experiencing homelessness may lack the
money, the supporting documents or the address they need to get one.

*Sources read on December 27, 2026. Simplified: PennDOT also asks for a Social Security card and, from age 18, two proofs
of address. This project has no connection to these offices, and this is not legal advice.*

## Try it

On the [live site](https://which-first.pages.dev), with no AI key:

1. Press **Load rules from 3 independent sites**.
2. Press **Just arrived**. The graph shows the loop, and the page says what would help.
3. Press the other three situations. The loop breaks at a different office each time and
   unrolls into numbered steps. Ticking documents yourself does the same.
4. Press **Confirm at …** on step 1. The partner's own window opens (allow pop-ups). Confirm
   there, and your checklist updates.
5. Finish every step of **Staying at a friend's**. The bank made an exception, so you are not done:
   the arrow that snapped comes back with a date. Press **Bring it to Palm Bank** to close it.
6. Open **requires.json validator** at the top to check your own files.

| Situation | A photo ID and… | The loop breaks at | Order |
| --- | --- | --- | --- |
| Just arrived | nothing else | nowhere: still blocked | |
| Staying at a friend's | Temporary stay letter | Palm Bank | bank, lease, utility |
| Have a guarantor | Guarantor letter | Harbour Lettings | lease, utility, bank |
| Have a job offer | Job offer letter (or payslips) | BrightGrid, using the reservation's offer letter | reserve, utility, bank, lease |

### Use the assistants

Open the assistant with the button at the top right of any of the four sites. Open **⚙ AI model
settings**, choose a provider, paste your key and select **Save and start**. Your messages and
the page data the assistant reads go to that provider. The form says which model it will use;
change it under **Advanced settings**. For a service that is not in the list, choose **Another
provider or my own server** and enter its address and model. It must accept OpenAI-style chat
requests from a browser.

On the validator page, try "Our library needs a student ID and gives a library card. Add it."
On the planner, ask "Why am I going in circles?" or "Ask Palm Bank what it accepts instead of a utility
bill." The hub asks you before it contacts a partner. The partner's agents then run in your
browser, on your key; the partner never receives the key.

Use a key with a low spending limit. Afterwards select **Delete setup** and
close the tab.

## How it meets the challenge

What the [challenge's rules](https://cognizant-agenticweb.devpost.com/rules) and
[specification](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) ask for,
where to see it, and what tests it. The last column names the commands in [Check it](#check-it).

| Asked for | Where to see it | Tested by |
| --- | --- | --- |
| A public file that describes the agent network | [agent-manifest.json](https://which-first.pages.dev/agent-manifest.json) and its networks: [our page's assistant](https://which-first.pages.dev/which_first_page.network.json) with three agents, and [the loop-finder for other sites](https://which-first.pages.dev/which_first.network.json). Each partner publishes its own | `conformance`, on all four sites |
| A runtime that runs it in the browser | [`vendor/agentify-website/`](vendor/agentify-website/), the challenge's own runtime, unchanged. There is no server | `conformance`, `e2e` |
| A way for people and agents to use it | Buttons and an assistant on every site. Other sites and their agents can [call the loop-finder](#use-this-from-your-own-site) | `e2e` |
| Settings for AI models and keys | **⚙ AI model settings** on every site: Otari, other providers, or your own server. The key goes only to the provider you choose | `e2e`, `conformance` |
| Agents that act on the website | They read your checklist, try "what if" plans, update ticks, and add an office or try a rule on the validator page | `e2e` |
| Work with other agentic websites | The hub's agent asks the bank's agent, on another origin. A fifth site, made for testing, calls the hub the same way | `e2e` |
| Your consent first | No partner is contacted before you press a button or agree on a card. Every change an assistant proposes is shown to you first | `e2e`, `conformance` |
| Private data stays private | Your checklist is saved in your browser only. A partner gets only the documents and question you approve, never your key. If you use the assistant, the AI provider you chose sees the chat | `e2e` |
| Something useful, not just a demo of technology | The whole flow works with no AI and no key. Code works out every loop and order. The AI only explains and passes on what you ask | `npm test`, `e2e` |
| A real problem | [Pennsylvania's loop](#this-happens-in-real-life), with official sources | |
| Something for the community | [`requires.json`](#requiresjson): a format, a schema, a [validator page](https://which-first.pages.dev/validator.html), a command line tool and a loop-finder any site can call | `npm test`, `e2e` |

## Run it on your own computer

You need [Node.js](https://nodejs.org/) 22 or newer. From this folder:

```shell
npm run build
npm start
```

Open http://127.0.0.1:8080/ and keep the terminal open. Use exactly that address: the hub is
on `127.0.0.1` and the partners are on `localhost` on purpose. On a local computer the agent
runtime copies a saved AI key into a cookie, and cookies ignore ports, so sharing one host
name would send your key to the partner sites.

The partners run at `localhost:8081` (Palm Bank), `localhost:8082` (BrightGrid) and `localhost:8083`
(Harbour Lettings).

## Check it

```shell
npm test
```

That covers the graph engine, the demo's rules and the hub's picture (all 1,024 possible
checklists), the validator and the built files. With the sites running, use a second terminal:

```shell
npm run e2e
npm run conformance
```

- `e2e` drives real Chrome through the four situations, the partner windows, the validator page, the partners' own pages,
  the agent chain across two origins, and a fifth site that uses our loop-finder.
  A small script plays the AI model, so it proves the wiring, not a real model's answers.
- `conformance` runs the challenge's own checker on all four sites at once. It needs the
  [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) repository next to this
  folder, or its path in `AGENTIC_WEB_DIR`. Reports go to `results/`. On a local address one
  warning is expected: `S2 site.https`. To include its one real model request, first set
  `CONFORMANCE_OTARI_API_KEY`.

## Where things are

```text
sites.config.json          each site's address, local and production
sites/<name>/              what is unique to a site: site.json (words), requires.json (rules),
                           theme.css, logo.svg and, for a partner, masthead.html (its look)
sites/which-first/         the hub's page, planner, graph, validator page and agent network
sites/which-first/bridge/  what other sites may use: the loop-finder, and nothing else
sites/which-first/examples/  the code that builders copy
packages/requires-json/    the reusable part: schema, validator, loop-finder, command line tool
packages/partner-kit/      the page, actions, bridge and agent network the 3 partners share
packages/site-kit/         styles, assistant section, 404 page and prompt rules all 4 sites share
vendor/agentify-website/   the challenge's browser runtime and tools, copied unchanged
scripts/                   build, serve, conformance, and the test site that calls us
tests/caller/              that test site, about food stalls. It is never published
dist/<env>/<name>/         build output: one self-contained static folder per site
```

The four situations are `presets` in `sites/which-first/site.json`.

Edit the sources, then run `npm run build` again. Do not edit `dist/`. A file in
`sites/<name>/` replaces the shared file with the same name, so a partner can have its own page.

## `requires.json`

Any organization can publish this file so that other sites can plan around its paperwork:

```json
{
  "requires_version": 1,
  "organization": { "id": "palm_bank", "name": "Palm Bank" },
  "documents": {
    "utility_bill": "Utility bill",
    "temporary_stay_letter": "Temporary stay letter",
    "bank_account_confirmation": "Bank account confirmation"
  },
  "services": [{
    "id": "open_account",
    "name": "Open a bank account",
    "needs": [{
      "document": "utility_bill",
      "accepts_instead": [{ "document": "temporary_stay_letter", "exception_notes": "It must name you.", "owed_within_days": 90 }]
    }],
    "issues": ["bank_account_confirmation"]
  }]
}
```

Every entry in `needs` is needed. Any one entry in `accepts_instead` can replace its document.
`owed_within_days` is for a substitute that only buys time: the document it replaces must still
come within that many days. A planner can then track the deadline instead of hiding it in a note.
Organizations that mean the same document must use the same id. Serve the file with
`Access-Control-Allow-Origin: *`. See the [schema](packages/requires-json/requires.schema.json).

Describe each office in a form, or open, drop, paste or fetch its file, in the hub's **requires.json validator** page
(`/validator.html`). It checks them in the browser with the same code as the planner, asks about
documents that may have two names, and shows each loop with the ways out that offices accept already. If there
is none, it tries a new rule that you name. You can save the picture and copy a plain summary to send. Or check files and addresses from the command line, and list the loops
between them:

```shell
npm run check-requires -- sites/palm-bank/requires.json sites/brightgrid/requires.json sites/harbour-lettings/requires.json
```

## Use this from your own site

Any website can send the rules of its own offices, about any topic, and get back the loops between
them, what opens each one, and an order of steps when there is one. We open no address, keep
nothing, and never see your page.

### From your page, with no AI and no key

Save this as `ask-which-first.js`, next to the `runtime/` folder from the challenge's
[agentify-website skill](https://github.com/cognizant-ai-labs/agentic-web/tree/main/skills/agentify-website/runtime):

```js
// Ask Which First? about any offices, from your own page. No AI and no key.
// Put this file next to the runtime/ folder that every agentified site has.
import { ActionBridgeClient } from "./runtime/action-transport.js";

/** Call it from a click: the visitor agrees to contact Which First?. */
export async function askWhichFirst(question, hub = "https://which-first.pages.dev") {
  const bridge = new ActionBridgeClient(`${hub}/bridge/action-bridge.html`, "Which First?");
  try {
    await bridge.connect(); // In a hidden frame. No window opens.
    return await bridge.request("execute", { name: "find_loops", args: question, requestId: crypto.randomUUID() });
  } catch (error) {
    return { ok: false, reason: error.message };
  } finally {
    bridge.dispose();
  }
}
```

Then call it from a click, because the visitor agrees to contact us:

```js
import { askWhichFirst } from "./ask-which-first.js";

document.querySelector("#find-loops").addEventListener("click", async () => {
  const answer = await askWhichFirst({
    services: [
      { office: "Gym", name: "Join", needs: [{ document: "Health check" }], gives: ["Member card"] },
      {
        office: "Doctor",
        name: "Get a health check",
        needs: [{ document: "Member card", accepts_instead: [{ document: "Passport", condition: "It must be valid." }] }],
        gives: ["Health check"],
      },
    ],
  });
  document.querySelector("#answer").textContent = answer.ok ? answer.summary : answer.reason;
});
```

- `answer.summary` is a few plain sentences you can show. The rest has names and ids: `loops` (each
  with `in_words` and `ways_out`), `plan` (an order, or what is missing), `documents_no_office_here_gives`
  and `maybe_the_same_document`. "No loop" is only as good as the names, so show those two as well.
- You can also send `held` (documents the visitor has) and `goals` (documents they want), as lists of
  names, and `files`, a list of `requires.json` texts, instead of `services` or next to them.
- `owed_within_days` on a substitute means that the first document must still come within that many days.
- When something is wrong you get `ok: false` and a `reason` that names it. The limits are 20 offices,
  40 services, 100 documents and 64 KB.

### From your assistant

Our network is `https://which-first.pages.dev/which_first`. Add these lines:

```text
In agent-manifest.json, next to your other partners:
  "allowed_peers": ["https://which-first.pages.dev"]

In your network's .hocon file:
  "link_labels": { "https://which-first.pages.dev/which_first": "Which First?" }

In the "tools" of the agent that may ask us:
  "https://which-first.pages.dev/which_first"

In that agent's instructions:
  - For loops in paperwork, or what to do first, ask which_first. Put the
    question first, then each office: what it needs, accepts instead (with
    any condition and deadline) and gives. Report its answer.
```

Your visitor sees a consent card with the first 140 characters of the request. Our agent then runs in
their browser, on their key, and gets the request and nothing else. Its only tool is the same
loop-finder, so it cannot contact this demo's bank, utility or landlord.

If your page sends a Content-Security-Policy, add `https://which-first.pages.dev` to `connect-src` and
`frame-src`.

### See it work from another site

`tests/caller/` is a made-up guide to opening a food stall. It is only for testing and is not one of
the four published sites.

```shell
npm run caller
```

Open http://[::1]:8084/ and use the buttons. `npm run caller:live` starts the same site against
the live hub.

## Put it online

The live sites are on Cloudflare Pages. To put up your own copy:

1. Choose four https addresses, one per site, and put them under `production` in
   `sites.config.json`. The build refuses shared or placeholder addresses.
2. Run `npm run build:production`.
3. Upload each folder in `dist/production/` as its own site. Netlify and Cloudflare Pages read
   the included `_headers` file. On another host, send the same headers yourself.
4. Run `npm run conformance -- --env production`, and `npm run e2e` with `SITES_ENV=production` set.

Never send `X-Frame-Options` or `frame-ancestors` for `bridge/`: partners load it in a frame.

## Limits

- Partners do not check documents and keep no records. A confirmation is only a receipt.
- The checklist believes what you tick. A receipt needs an answer from the office's own window:
  a reference that is only typed in the chat is refused.
- The hub plans only when all three files load, because a partial plan could be wrong.
- Reload the page and you must press the button again: consent is not remembered. Your ticks,
  receipts and deadlines are, in this browser only. **Reset** forgets them.
- A deadline counts from the day you confirm here. Only the calendar file you save reminds you.
- The plan is the shortest possible up to 14 reachable services. Above that it is correct and
  has no useless step, but a shorter one may exist.
- Everything in the agent networks, instructions included, is public.

## License

[Apache-2.0](LICENSE).
