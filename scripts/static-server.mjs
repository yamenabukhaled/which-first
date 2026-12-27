// A small static file server that sends the headers in a site's _headers file, as Netlify and
// Cloudflare Pages do. Used by serve.mjs and caller.mjs.
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";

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

/**
 * Serve one built site on its own origin, to this computer only.
 *
 * @param {string} folder The built site.
 * @param {string} origin Such as "http://localhost:8081" or "http://[::1]:8084".
 * @return {Promise<http.Server>} The server, once it listens.
 */
export async function serveFolder(folder, origin) {
  // Read again for each request, so that a new build needs no restart. Read now to fail early.
  const readRules = async () => parseHeaders(await readFile(path.join(folder, "_headers"), "utf8"));
  await readRules();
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
        for (const rule of await readRules()) if (matches(rule.path, url)) Object.assign(headers, rule.headers);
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
  const { port, hostname } = new URL(origin);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(port), hostname === "[::1]" ? "::1" : "127.0.0.1", resolve);
  });
  return server;
}
