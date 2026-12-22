// Runs the challenge's own checker on all four sites at once. Start the sites first.
// Usage: node scripts/conformance.mjs [--env production]
// Set AGENTIC_WEB_DIR if the agentic-web repository is not next to this folder.
import { spawn } from "node:child_process";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { values: options } = parseArgs({ options: { env: { type: "string", default: "local" } } });
const checker = path.join(process.env.AGENTIC_WEB_DIR || path.join(ROOT, "..", "agentic-web"), "conformance", "check_site.mjs");
await access(checker).catch(() => {
  console.error(`No checker at ${checker}. Clone cognizant-ai-labs/agentic-web next to this folder, or set AGENTIC_WEB_DIR.`);
  process.exit(2);
});
const origins = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"))[options.env];
const results = path.join(ROOT, "results");
await mkdir(results, { recursive: true });

async function check(name, origin) {
  const args = [checker, `${origin}/`, ...(options.env === "local" ? ["--local-site"] : [])];
  const child = spawn(process.execPath, args);
  let report = "";
  child.stdout.on("data", (chunk) => { report += chunk; });
  child.stderr.on("data", (chunk) => { report += chunk; });
  const code = await new Promise((resolve) => child.on("close", resolve));
  await writeFile(path.join(results, `${name}.txt`), report);
  console.log(`\n${name} (full report: results/${name}.txt)`);
  for (const line of report.split("\n")) if (/^(FAIL|WARN|REVIEW|Result:|Check failed|Page check (stopped|: not run))/.test(line)) console.log(`  ${line.trim()}`);
  return code === 0;
}

console.log("Checking all sites in parallel. This takes a few minutes…");
const passed = await Promise.all(Object.entries(origins).map(([name, origin]) => check(name, origin)));
process.exitCode = passed.every(Boolean) ? 0 : 1;
