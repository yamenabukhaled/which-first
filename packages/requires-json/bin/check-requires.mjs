#!/usr/bin/env node
// Validate requires.json files and report the loops between them.
// Usage: node check-requires.mjs <file or URL> [...more]
import { readFile } from "node:fs/promises";
import { validateRequires } from "../lib/validate.js";
import { conditionText } from "../lib/conditions.js";
import { buildGraph, findBreaks, findLoops } from "../lib/graph.js";

const sources = process.argv.slice(2);
if (!sources.length) {
  console.error("Usage: node check-requires.mjs <file or URL> [...more]");
  process.exit(2);
}

async function read(source) {
  if (!/^https?:\/\//.test(source)) return readFile(source, "utf8");
  const response = await fetch(source);
  if (!response.ok) throw new Error(`answered ${response.status}`);
  return response.text();
}

const files = [];
let failed = false;
for (const source of sources) {
  let errors;
  try {
    const file = JSON.parse(await read(source));
    errors = validateRequires(file);
    if (!errors.length) files.push(file);
  } catch (error) {
    errors = [error.message];
  }
  console.log(`${errors.length ? "INVALID" : "valid  "}  ${source}`);
  for (const error of errors) console.log(`         - ${error}`);
  failed ||= errors.length > 0;
}

if (files.length) {
  let graph;
  try {
    graph = buildGraph(files);
  } catch (error) { // Two files describe the same service.
    console.error(`\n${error.message}`);
    process.exit(1);
  }
  const loops = findLoops(graph);
  console.log(`\n${loops.length} loop(s) between ${graph.services.size} service(s).`);
  for (const loop of loops) {
    console.log(`\n  ${[...loop.map((edge) => edge.from), loop[0].from].join(" -> ")}`);
    const breaks = findBreaks(graph, loop);
    for (const item of breaks) {
      const owed = conditionText("", item.owedWithinDays, item.askedFor);
      console.log(`    can break at ${item.service}: ${item.substitute} instead of ${item.askedFor}${owed && `. ${owed}`}`);
    }
    if (!breaks.length) console.log("    no published substitute breaks this loop");
  }
}
process.exitCode = failed ? 1 : 0;
