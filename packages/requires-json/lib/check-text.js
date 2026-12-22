// Check pasted text: one requires.json file or a list of them. It only joins the
// validator and the loop-finder, so a page, a test and the planner all agree.
import { buildGraph, findBreaks, findLoops } from "./graph.js";
import { validateRequires } from "./validate.js";

const MAX_CHARACTERS = 200000;

/**
 * @param {string} text JSON text.
 * @return {object} {problem, files, graph, loops}.
 *   problem  why the text as a whole cannot be used, or "".
 *   files    for each file: {name, errors}, in order.
 *   graph    from buildGraph(), or null while anything is wrong.
 *   loops    each loop with the substitutes that can break it: {edges, breaks}.
 */
export function checkText(text) {
  const result = { problem: "", files: [], graph: null, loops: [] };
  if (text.length > MAX_CHARACTERS) return { ...result, problem: `The text is longer than ${MAX_CHARACTERS} characters.` };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ...result, problem: `This is not valid JSON. ${error.message}` };
  }
  const files = Array.isArray(parsed) ? parsed : [parsed];
  if (!files.length) return { ...result, problem: "The list is empty. Add at least one requires.json file." };
  result.files = files.map((file, index) => ({
    name: typeof file?.organization?.name === "string" && file.organization.name ? file.organization.name : `File ${index + 1}`,
    errors: validateRequires(file),
  }));
  if (result.files.some((file) => file.errors.length)) return result;
  try {
    result.graph = buildGraph(files);
  } catch (error) {
    return { ...result, problem: error.message }; // Two files define the same service.
  }
  result.loops = findLoops(result.graph).map((edges) => ({ edges, breaks: findBreaks(result.graph, edges) }));
  return result;
}
