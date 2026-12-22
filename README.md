# Which First?

The bank wants a utility bill. The utility wants a signed lease. The landlord wants a bank
account. **Which First?** finds the loop, finds the one exception that breaks it, and gives
you the order to do things in.

Four independent open agentic websites work together. Every company, document and rule here
is made up. Nothing is legal, visa or financial advice.

| Site | Local address | Its job |
| --- | --- | --- |
| Which First? (hub) | http://127.0.0.1:8080/ | Keeps your checklist in your browser, finds loops, works out the order |
| Palm Bank | http://localhost:8081/ | Opens an account |
| BrightGrid Utilities | http://localhost:8082/ | Starts electricity and water |
| Harbour Lettings | http://localhost:8083/ | Reserves a home, signs the lease |

There is no backend, database or package to install. Everything runs in the browser.

## Run it

You need [Node.js](https://nodejs.org/) 22 or newer. From this folder:

```shell
npm run build
npm start
```

Open http://127.0.0.1:8080/ and keep the terminal open. Use exactly that address: the hub is
on `127.0.0.1` and the partners are on `localhost` on purpose. On a local computer the agent
runtime copies a saved AI key into a cookie, and cookies ignore ports, so sharing one host
name would send your key to the partner sites.

Try this, with no AI key:

1. Press **Read the rules from these 3 sites**.
2. Tick **Photo ID** only. You are still blocked, and the page says what would help.
3. Tick **Temporary stay letter**. The bank can now go first.
4. Untick it and tick **Guarantor letter**, then **Job offer letter** instead. The loop breaks
   at a different office each time.
5. Press **Confirm at …** on step 1. The partner's own window opens (allow pop-ups). Confirm
   there, and your checklist updates.

| You have a photo ID and… | The loop breaks at | Order |
| --- | --- | --- |
| nothing else | nowhere: still blocked | |
| Temporary stay letter | Palm Bank | bank, lease, utility |
| Guarantor letter | Harbour Lettings | lease, utility, bank |
| Job offer letter or payslips | BrightGrid, using the reservation's offer letter | reserve, utility, bank, lease |

### Use the assistants

Open **⚙ AI model settings** on any of the sites, choose a provider, paste your key and select
**Save and start**. Your messages and the page data the assistant reads go to that provider.
Then ask "Why am I going in circles?" or "Ask Palm Bank what it accepts instead of a utility
bill." The hub asks you before it contacts a partner. The partner's agents then run in your
browser, on your key; the partner never receives the key.

For local tests use a key with a low spending limit. Afterwards select **Delete setup** and
close the tab.

## Check it

```shell
npm test
```

That covers the graph engine, the demo's rules (all 1,024 possible checklists) and the built
files. With the sites running, use a second terminal:

```shell
npm run e2e
npm run conformance
```

- `e2e` drives real Chrome through the partner windows and the agent chain across two origins.
  A small script plays the AI model, so it proves the wiring, not a real model's answers.
- `conformance` runs the challenge's own checker on all four sites at once. It needs the
  [agentic-web](https://github.com/cognizant-ai-labs/agentic-web) repository next to this
  folder, or its path in `AGENTIC_WEB_DIR`. Reports go to `results/`. On a local address one
  warning is expected: `S2 site.https`. To include its one real model request, first set
  `CONFORMANCE_OTARI_API_KEY`.

## Where things are

```text
sites.config.json          each site's address, local and production
sites/<name>/              what is unique to a site: site.json (words), requires.json (rules)
sites/which-first/         the hub's page, planner and agent network
packages/requires-json/    the reusable part: schema, validator, loop-finder, command line tool
packages/partner-kit/      the page, actions, bridge and agent network the 3 partners share
packages/site-kit/         styles, assistant section and prompt rules all 4 sites share
vendor/agentify-website/   the challenge's browser runtime and tools, copied unchanged
scripts/                   build, serve, conformance
dist/<env>/<name>/         build output: one self-contained static folder per site
```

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
      "accepts_instead": [{ "document": "temporary_stay_letter", "exception_notes": "Bring a bill within 90 days." }]
    }],
    "issues": ["bank_account_confirmation"]
  }]
}
```

Every entry in `needs` is needed. Any one entry in `accepts_instead` can replace its document.
Organizations that mean the same document must use the same id. Serve the file with
`Access-Control-Allow-Origin: *`. See the [schema](packages/requires-json/requires.schema.json).

Check files, or addresses, and list the loops between them:

```shell
npm run check-requires -- sites/palm-bank/requires.json sites/brightgrid/requires.json sites/harbour-lettings/requires.json
```

## Put it online

1. Choose four https addresses, one per site, and put them under `production` in
   `sites.config.json`. The build refuses shared or placeholder addresses.
2. Run `npm run build:production`.
3. Upload each folder in `dist/production/` as its own site. Netlify and Cloudflare Pages read
   the included `_headers` file. On another host, send the same headers yourself.
4. Run `npm run conformance -- --env production`.

Never send `X-Frame-Options` or `frame-ancestors` for `bridge/`: partners load it in a frame.

## Limits

- Partners do not check documents and keep no records. A confirmation is only a receipt.
- The checklist believes what you tick.
- The hub plans only when all three files load, because a partial plan could be wrong.
- Reload the page and you must press the button again: consent is not remembered.
- The plan is the shortest possible up to 14 reachable services. Above that it is correct but
  may include extra steps.
- Everything in the agent networks, instructions included, is public.
