// Serves the four built sites on four local origins, with the headers in each _headers file.
// Usage: node scripts/serve.mjs        (stop with Ctrl+C)
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

/** Read "path, then indented Name: value lines", the format static hosts use. */
function parseHeaders(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) rules.push({ path: line.trim(), headers: {} });
    else if (line.trim()) {
      const colon = line.indexOf(":");
      rules.at(-1).headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  }
  return rules;
}

const matches = (rule, url) => (rule.endsWith("*") ? url.startsWith(rule.slice(0, -1)) : rule === url);

async function serveSite(name, origin) {
  const folder = path.join(ROOT, "dist", "local", name);
  const rules = parseHeaders(await readFile(path.join(folder, "_headers"), "utf8"));
  const server = http.createServer(async (request, response) => {
    let status = 200;
    let body;
    const headers = { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" };
    try {
      const url = decodeURIComponent(new URL(request.url, origin).pathname);
      const file = path.join(folder, url.endsWith("/") ? `${url}index.html` : url);
      if (!["GET", "HEAD"].includes(request.method)) status = 405;
      else if (!file.startsWith(folder + path.sep) || url === "/_headers") status = 404;
      else {
        body = await readFile(file);
        headers["Content-Type"] = TYPES[path.extname(file)] || "text/plain; charset=utf-8";
        for (const rule of rules) if (matches(rule.path, url)) Object.assign(headers, rule.headers);
      }
    } catch (error) {
      status = error instanceof URIError ? 400 : 404;
    }
    // Static hosts answer a missing address with the site's own 404 page.
    if (status === 404) {
      body = await readFile(path.join(folder, "404.html")).catch(() => undefined);
      if (body) headers["Content-Type"] = TYPES[".html"];
    }
    response.writeHead(status, headers);
    response.end(request.method === "HEAD" ? undefined : body ?? http.STATUS_CODES[status]);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(new URL(origin).port), "127.0.0.1", resolve); // This computer only.
  });
  console.log(`${name.padEnd(18)} ${origin}/`);
}

const { local } = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
try {
  await Promise.all(Object.entries(local).map(([name, origin]) => serveSite(name, origin)));
  console.log("\nOpen the first address. Stop with Ctrl+C.");
} catch (error) {
  if (error.code === "ENOENT") console.error("Nothing to serve yet. Run: npm run build");
  else if (error.code === "EADDRINUSE") console.error(`Port ${error.port} is in use. Stop that program, or change the port in sites.config.json and rebuild.`);
  else console.error(error);
  process.exit(1);
}
