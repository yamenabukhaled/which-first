// Starts Stallwise, a made-up site about food stalls that calls Which First? the way any other
// site can. It is only for testing: it is not one of the four sites and is never deployed.
//
// Usage: npm run caller            calls the hub on this computer, and starts it when needed
//        npm run caller:live       calls https://which-first.pages.dev
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFolder } from "./static-server.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const at = (...parts) => path.join(ROOT, ...parts);
const VENDOR = at("vendor", "agentify-website");
// A host name of its own. The runtime keeps a saved AI key in a cookie, cookies ignore ports,
// and "localhost" and "127.0.0.1" already belong to our offices and our hub.
export const CALLER = "http://[::1]:8084";

/**
 * Build the calling site.
 *
 * @param {string} hub The origin of the Which First? it calls.
 * @param {string} folder Where to write it.
 */
export async function buildCaller(hub, folder) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await cp(path.join(VENDOR, "runtime"), path.join(folder, "runtime"), { recursive: true });
  await cp(at("packages", "site-kit", "site.js"), path.join(folder, "site.js"));
  await cp(at("packages", "site-kit", "dom.js"), path.join(folder, "dom.js"));
  // The very file that builders are told to copy.
  await cp(at("sites", "which-first", "examples", "ask-which-first.js"), path.join(folder, "ask-which-first.js"));
  for (const name of await readdir(at("tests", "caller"))) {
    const text = await readFile(at("tests", "caller", name), "utf8");
    await writeFile(path.join(folder, name), text.replaceAll("@@hub@@", hub).replaceAll("@@hubHost@@", new URL(hub).host));
  }
  const styles = [at("packages", "site-kit", "base.css"), path.join(VENDOR, "templates", "assistant.css"), path.join(folder, "theme.css")];
  await writeFile(path.join(folder, "styles.css"), (await Promise.all(styles.map((file) => readFile(file, "utf8")))).join("\n"));
  // What a caller's own policy must allow: the hub in connect-src and in frame-src.
  const policy = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    `connect-src 'self' ${hub} https: http://localhost:* http://127.0.0.1:*`, `frame-src ${hub}`, "worker-src 'self'", "object-src 'none'", "base-uri 'self'"].join("; ");
  await writeFile(path.join(folder, "_headers"), `/\n  Content-Security-Policy: ${policy}\n`);
  await run([path.join(VENDOR, "scripts", "build_network.mjs"), path.join(folder, "stallwise.hocon"), "--manifest", path.join(folder, "agent-manifest.json")]);
}

/** Run a Node script. Show its output only when it fails. */
function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: ROOT });
    let output = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", (code) => (code ? reject(new Error(output)) : resolve(output)));
  });
}

const answers = (url) => fetch(url).then((response) => response.ok, () => false);

async function main() {
  const live = process.argv.includes("--live");
  const hub = JSON.parse(await readFile(at("sites.config.json"), "utf8"))[live ? "production" : "local"]["which-first"];
  if (!live) {
    if (!existsSync(at("dist", "local", "which-first", "bridge", "bridge-actions.js"))) await run([at("scripts", "build.mjs")]);
    if (await answers(`${hub}/`)) console.log(`Using the hub that already runs at ${hub}/`);
    else {
      const sites = spawn(process.execPath, [at("scripts", "serve.mjs")], { stdio: ["ignore", "ignore", "inherit"] });
      process.on("exit", () => sites.kill());
      console.log(`Started the four sites. The hub is at ${hub}/`);
    }
  }
  if (!await answers(`${hub}/bridge/bridge-actions.js`) && live) console.log(`Note: ${hub} does not share find_loops yet, so calls will fail until it is deployed.`);
  const folder = at("dist", "test", "caller");
  await buildCaller(hub, folder);
  await serveFolder(folder, CALLER);
  console.log(`\nStallwise, the calling site: ${CALLER}/\nIt calls ${hub}. Open it in Chrome. Stop with Ctrl+C.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${error.port} is in use. Stallwise may already be running at ${CALLER}/` : error);
    process.exit(1);
  });
}
