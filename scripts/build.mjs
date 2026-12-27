// Builds four self-contained static sites into dist/<environment>/<site>/.
// It only copies files and fills in @@name@@ parts: no bundler, so dist/ stays readable.
//
// Usage: node scripts/build.mjs [--env local|production]
import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { validateRequires } from "../packages/requires-json/lib/validate.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const VENDOR = path.join(ROOT, "vendor", "agentify-website");
const at = (...parts) => path.join(ROOT, ...parts);
const read = async (file) => (await readFile(file, "utf8")).replaceAll("\r\n", "\n");
const readJson = async (file) => JSON.parse(await read(file));
const toJson = (value) => `${JSON.stringify(value, null, 2)}\n`;

const { values: options } = parseArgs({ options: { env: { type: "string", default: "local" } } });
const origins = (await readJson(at("sites.config.json")))[options.env];
if (!origins) throw new Error(`sites.config.json has no "${options.env}" environment.`);
checkOrigins(origins, options.env);

const names = Object.keys(origins);
const sites = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await readJson(at("sites", name, "site.json"))])));
const rules = Object.fromEntries(await Promise.all(["grounding_rules", "partner_rules", "cruse_rules"].map(
  async (rule) => [rule, (await read(at("packages", "site-kit", "rules", `${rule}.txt`))).trim()],
)));
await Promise.all(names.map(buildSite));
console.log(`Built ${names.length} sites in dist/${options.env}/`);

/** Independent origins are the point of this project, so refuse anything else. */
function checkOrigins(map, env) {
  const values = Object.values(map);
  for (const value of values) {
    const url = new URL(value);
    if (url.origin !== value) throw new Error(`${value} must be an origin only, such as https://bank.example.com.`);
    if (env !== "local" && url.protocol !== "https:") throw new Error(`${value} must use https.`);
    if (env !== "local" && url.hostname.endsWith(".example")) throw new Error(`Put your real address for ${value} in sites.config.json first.`);
  }
  if (new Set(values).size !== values.length) throw new Error("Every site needs its own origin.");
}

async function buildSite(name) {
  const site = sites[name];
  const out = at("dist", options.env, name);
  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, "js"), { recursive: true });

  // 1. Copy the shared files, then the site's own, which win when names match.
  await cp(path.join(VENDOR, "runtime"), path.join(out, "runtime"), { recursive: true });
  await cp(at("packages", "requires-json", "lib"), path.join(out, "js", "requires-json"), { recursive: true });
  for (const file of ["dom.js", "fonts.js", "assistant-drawer.js", "assistant-setup.js"]) await cp(at("packages", "site-kit", file), path.join(out, "js", file));
  for (const file of ["site.js", "404.html"]) await cp(at("packages", "site-kit", file), path.join(out, file));
  if (site.kind === "partner") await cp(at("packages", "partner-kit"), out, { recursive: true });
  await cp(at("sites", name), out, { recursive: true });
  if (site.kind === "hub") {
    await cp(at("packages", "requires-json", "requires.schema.json"), path.join(out, "requires.schema.json"));
    // Copies made now, so showing a partner's logo contacts no partner.
    for (const partner of site.partners) await cp(at("sites", partner, "logo.svg"), path.join(out, "logos", `${partner}.svg`));
  }

  // 2. Write the files that depend on this site's settings and on the environment.
  const partners = await Promise.all((site.partners || []).map(partnerEntry));
  const words = {
    ...site,
    ...rules,
    readTool: site.kind === "hub" ? "website_get_plan" : "website_get_requirements",
    // The same rules for the hub's rules editor, which reads the validator page instead.
    editor_rules: rules.grounding_rules.replaceAll("@@readTool@@", "website_get_offices"),
    sampleQueries: JSON.stringify(site.sampleQueries),
    linkLabels: JSON.stringify(Object.fromEntries(partners.map((partner) => [partner.network, partner.name]))),
    // The network that other sites call: its own rules name its own tool.
    loop_rules: rules.grounding_rules.replaceAll("@@readTool@@", "website_find_loops"),
    otherDescription: site.forOtherSites?.description,
    otherSampleQueries: JSON.stringify(site.forOtherSites?.sampleQueries),
    // The code for builders on the validator page, straight from the files that the tests run.
    ...(site.kind === "hub" ? {
      exampleAsk: await example(name, "ask-which-first.js"),
      exampleClick: await example(name, "on-click.js"),
      exampleAgent: await example(name, "agent-lines.txt"),
    } : {}),
    exceptionDeskTools: JSON.stringify(["website_get_plan", ...partners.map((partner) => partner.network)]),
    host: new URL(origins[name]).host,
    hubOrigin: origins[names.find((other) => sites[other].kind === "hub")],
    fontLinks: (site.fonts || []).map((url) => `<link rel="stylesheet" href="${url.replaceAll("&", "&amp;")}">`).join("\n    "),
    masthead: site.kind === "partner" ? (await read(path.join(out, "masthead.html"))).trim() : "",
    // Plain links, for the hub's footer. Nothing is contacted until one is clicked.
    originLinks: partners.map(({ name: partner, origin }) => `<li><a href="${origin}/" target="_blank" rel="noopener">${partner} <span>${new URL(origin).host}</span></a><a class="rules" href="${origin}/requires.json" target="_blank" rel="noopener" aria-label="${partner}'s requires.json">Rules</a></li>`).join(""),
    // A partner's first questions. The last sample is one it cannot help with, so it is left out.
    askPrompts: promptButtons(site.sampleQueries.slice(0, -1)),
    // The hub has its own version, with its own words and look.
    assistantSection: (await read(site.kind === "hub" ? at("sites", name, "assistant-section.html") : at("packages", "site-kit", "assistant-section.html"))).trim(),
  };
  // The hub's two pages have their own words for the assistant, in site.json.
  for (const [page, { askIntro, questions } = {}] of Object.entries(site.pages || { "index.html": undefined })) {
    const own = questions ? { askIntro, askPrompts: promptButtons(questions) } : {};
    await writeFile(path.join(out, page), await loadFaster(fill(await read(path.join(out, page)), { ...words, ...own }), out));
  }
  await writeFile(path.join(out, "404.html"), await loadFaster(fill(await read(path.join(out, "404.html")), words), out));
  const hocon = path.join(out, `${site.network}.hocon`);
  await writeFile(hocon, fill(await read(path.join(out, "network.hocon")), words));
  await writeFile(path.join(out, "styles.css"), await styles(site, out));
  // These are now part of the files above.
  for (const file of ["site.json", "network.hocon", "theme.css", "partner.css", "masthead.html", "assistant-section.html"]) await rm(path.join(out, file), { force: true });
  await writeFile(path.join(out, "agent-manifest.json"), toJson(makeManifest(site, partners)));
  const published = [site.network, ...(site.forOtherSites ? [site.forOtherSites.network] : [])];
  await writeFile(path.join(out, "links.json"), toJson({ version: 1, networks: Object.fromEntries(published.map((network) => [network, {}])) }));
  await writeFile(path.join(out, "site-config.js"), siteConfig(site, partners));
  await writeFile(path.join(out, "_headers"), headers(site, partners));
  if (site.kind === "partner") {
    const errors = validateRequires(await readJson(path.join(out, "requires.json")));
    if (errors.length) throw new Error(`${name}/requires.json:\n${errors.join("\n")}`);
  }

  // 3. Let the skill's own builder write and check the published network and the bridge.
  await run([path.join(VENDOR, "scripts", "build_network.mjs"), hocon, "--manifest", path.join(out, "agent-manifest.json")], name);
  if (site.forOtherSites) await buildForOtherSites(name, site, words, out);
}

/**
 * The hub publishes a second network, for other sites. The skill's builder checks only the first
 * network of a manifest, so this one is built in a folder of its own, with a manifest that has
 * nothing else, and then moved next to the first.
 */
async function buildForOtherSites(name, site, words, out) {
  const folder = path.join(out, "for-other-sites");
  const { network } = site.forOtherSites;
  await mkdir(folder);
  await writeFile(path.join(folder, `${network}.hocon`), fill(await read(path.join(out, "network-for-other-sites.hocon")), words));
  await writeFile(path.join(folder, "agent-manifest.json"), toJson(makeManifest({ ...site, ...site.forOtherSites, forOtherSites: undefined, agentTools: ["find_loops"] }, [])));
  await run([path.join(VENDOR, "scripts", "build_network.mjs"), path.join(folder, `${network}.hocon`), "--manifest", path.join(folder, "agent-manifest.json"), "--runtime", path.join(VENDOR, "runtime")], `${name}, for other sites`);
  for (const file of [`${network}.hocon`, `${network}.network.json`]) await cp(path.join(folder, file), path.join(out, file));
  await rm(folder, { recursive: true });
  await rm(path.join(out, "network-for-other-sites.hocon"));
}

/** An example file, as text that is safe inside a page. */
async function example(name, file) {
  const text = (await read(at("sites", name, "examples", file))).trim();
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

async function partnerEntry(name) {
  const file = await readJson(at("sites", name, "requires.json"));
  return {
    name: sites[name].brand,
    organization: file.organization.id,
    origin: origins[name],
    network: `${origins[name]}/${sites[name].network}`,
    logo: `logos/${name}.svg`,
  };
}

/** The assistant's example questions. */
function promptButtons(questions) {
  return questions.map((text) => `<button type="button">${text}</button>`).join("");
}

/**
 * Let a page show without waiting. Fonts from other sites no longer hold it back, and the
 * browser learns about every module at once instead of finding them one import at a time.
 */
async function loadFaster(html, out) {
  const entries = [...html.matchAll(/<script type="module" src="([^"]+)"/g)].map(([, src]) => src);
  const modules = new Set();
  const follow = async (file) => {
    if (modules.has(file) || file.startsWith("runtime/")) return; // The assistant's runtime can wait.
    modules.add(file);
    // site-config.js is written later. It imports nothing.
    const code = file === "site-config.js" ? "" : await read(path.join(out, file));
    for (const [, target] of code.matchAll(/^import [^;]*?from "(\.[^"]+)";/gm)) {
      await follow(path.posix.join(path.posix.dirname(file), target));
    }
  };
  for (const entry of entries) await follow(entry);
  const hints = [...modules].filter((file) => !entries.includes(file)).map((file) => `<link rel="modulepreload" href="${file}">`);
  // The 404 page has no other script, so it names fonts.js itself.
  if (!entries.includes("js/fonts.js")) hints.push('<script type="module" src="js/fonts.js"></script>');
  return html
    .replaceAll('<link rel="stylesheet" href="https://', '<link rel="preload" as="style" data-font href="https://')
    .replace('<script type="module"', () => [...hints, '<script type="module"'].join("\n    "));
}

/** Replace @@name@@ parts, twice because the assistant section and rules hold some too. */
function fill(text, words) {
  const once = (input) => input.replace(/@@(\w+)@@/g, (whole, key) => {
    if (typeof words[key] !== "string") throw new Error(`No value for ${whole}.`);
    return words[key];
  });
  return once(once(text));
}

function siteConfig(site, partners) {
  const lines = ["// Written by scripts/build.mjs. Change site.json or sites.config.json instead."];
  const add = (key, value) => lines.push(`export const ${key} = ${JSON.stringify(value, null, 2)};`);
  add("BRAND", site.brand);
  if (site.kind === "hub") {
    add("GOALS", site.goals);
    add("PRESETS", site.presets);
    add("PARTNERS", partners.map(({ name, organization, origin, logo }) => ({ name, organization, origin, logo })));
  } else {
    add("REFERENCE_PREFIX", site.referencePrefix);
    add("CONFIRM_NOTE", site.confirmNote);
    add("FONTS", site.fonts); // Stylesheets for the confirmation window.
    // The exact sites that may open our confirmation window.
    add("CONFIRM_CALLERS", names.filter((name) => sites[name].kind === "hub").map((name) => origins[name]));
  }
  return `${lines.join("\n")}\n`;
}

function makeManifest(site, partners) {
  const { network, frontAgent } = site;
  // The first network runs on our own page. The second, on the hub only, is for other sites.
  const published = [site, ...(site.forOtherSites ? [site.forOtherSites] : [])];
  const router = "https://api.otari.ai/api/v1";
  return {
    brand: site.brand,
    networks: published.map((item) => ({
      name: item.network,
      front_man: item.frontAgent,
      hocon: `./${item.network}.network.json`,
      description: item.description,
      tags: ["agentified-website", "requires-json"],
      sample_queries: item.sampleQueries,
    })),
    llm_router: { base_url: router, mock: false, byok_router: router },
    allowed_peers: partners.map((partner) => partner.origin),
    peer_policy: {
      mode: "closed",
      deny_origins: [],
      note: partners.length
        ? "Calls only the partner sites in allowed_peers, after the visitor agrees, plus page-local actions."
        : "Local agents and page-local actions only.",
    },
    agent_mcp: {
      protocol: "nsdeploy-agent-mcp/v1",
      network,
      front_man: frontAgent,
      available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host.",
    },
    theme: { primary: site.primary },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: published.map((item) => ({ network: item.network, front_man: item.frontAgent, aliases: [item.network, item.frontAgent], url: item.network })),
      imports: [],
      link_updates: { mode: "browser-local" },
    },
    deployment: {
      mode: "static",
      self_contained_runtime: true,
      browser_mock: false,
      direct_byok: true,
      direct_mcp_requires_cors: true,
      public_mcp_facade: false,
    },
    actions: {
      version: 1,
      module: "./site-actions.js",
      bridge: "./bridge/action-bridge.html",
      agentTools: site.agentTools || (site.kind === "hub"
        ? ["get_plan", "try_plan", "update_checklist", "get_offices", "save_office", "change_rule", "find_loops"]
        : ["get_requirements", "check_documents", "confirm_service"]),
    },
  };
}

/** Shared styles first, then the site's own theme.css, so the theme wins. */
async function styles(site, out) {
  const base = await read(at("packages", "site-kit", "base.css"));
  const assistant = await read(path.join(VENDOR, "templates", "assistant.css"));
  const colors = "#agent-app { --ns-primary: var(--brand); --ns-accent: var(--brand); --ns-font: var(--body); }";
  const partner = site.kind === "partner" ? await read(path.join(out, "partner.css")) : "";
  const theme = await read(path.join(out, "theme.css"));
  return [`:root { --brand: ${site.primary}; }`, base, assistant, colors, partner, theme].join("\n");
}

/** Netlify and Cloudflare Pages read this file. scripts/serve.mjs applies it locally too. */
function headers(site, partners) {
  const open = ["agent-manifest.json", `${site.network}.network.json`, ...(site.forOtherSites ? [`${site.forOtherSites.network}.network.json`] : []), "links.json", "agent-mcp.json",
    ".well-known/nsdeploy.json", ".well-known/nsdeploy-agent.json",
    site.kind === "hub" ? "requires.schema.json" : "requires.json"];
  const frames = partners.map((partner) => partner.origin).join(" ") || "'none'";
  // connect-src stays wide because the visitor may choose any model provider, or a model
  // server on their own computer. Scripts may come only from this site.
  // Fonts come from two font services. fontshare.com answers with addresses that have no
  // scheme, so its entry has none either.
  const hub = site.kind === "hub";
  const page = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://api.fontshare.com https://fonts.googleapis.com",
    "font-src 'self' cdn.fontshare.com https://fonts.gstatic.com", "img-src 'self' data:",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*", `frame-src ${frames}`,
    "worker-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
  ].join("; ");
  const pages = ["/", "/index.html", "/bridge/*", ...(hub ? ["/validator", "/validator.html"] : [])];
  const rule = (url, name, value) => `${url}\n  ${name}: ${value}\n`;
  return [
    ...open.map((file) => rule(`/${file}`, "Access-Control-Allow-Origin", "*")),
    ...pages.map((url) => rule(url, "Content-Security-Policy", page)),
    rule("/runtime/sandbox-worker.js", "Content-Security-Policy", "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'"),
  ].join("");
}

function run(args, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args);
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`${label}: the network build failed.\n${output}`));
      else {
        // The network for other sites answers in plain text on purpose, so it has no "cruse" block.
        for (const line of output.split("\n")) if (/warning/i.test(line) && !line.includes(`No "cruse" block`)) console.log(`${label}: ${line.trim()}`);
        resolve();
      }
    });
  });
}
