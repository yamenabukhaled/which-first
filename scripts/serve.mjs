// Serves the four built sites on four local origins, with the headers in each _headers file.
// Usage: node scripts/serve.mjs        (stop with Ctrl+C)
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFolder } from "./static-server.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { local } = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
try {
  await Promise.all(Object.entries(local).map(async ([name, origin]) => {
    await serveFolder(path.join(ROOT, "dist", "local", name), origin);
    console.log(`${name.padEnd(18)} ${origin}/`);
  }));
  console.log("\nOpen the first address. Stop with Ctrl+C.");
} catch (error) {
  if (error.code === "ENOENT") console.error("Nothing to serve yet. Run: npm run build");
  else if (error.code === "EADDRINUSE") console.error(`Port ${error.port} is in use. Stop that program, or change the port in sites.config.json and rebuild.`);
  else console.error(error);
  process.exit(1);
}
