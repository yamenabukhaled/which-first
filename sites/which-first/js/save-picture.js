// Saves a scene as a PNG, to send to an office. It draws the scene again, out of sight and
// always equally wide, so the file is the same on a phone and in the middle of an animation.
//
// The browser can turn an SVG into an image, but then the page's fonts are missing. So this
// copies each shape onto a canvas, with the style the page gave it.
import { el } from "./dom.js";
import { GraphView } from "./graph-view.js";

const WIDTH = 900;
const MARGIN = 32;
const SCALE = 2; // Sharp on a good screen.

/**
 * @param {object} scene From graph-scene.js.
 * @param {object} words {title, detail, name}: the headline, the sentence below it, and the file's name.
 */
export async function savePicture(scene, { title, detail, name }) {
  const canvas = await drawPicture(scene, title, detail);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const link = el("a", "", { href: URL.createObjectURL(blob), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

async function drawPicture(scene, title, detail) {
  const heading = el("p", "", { className: "print-title" }, [title]);
  const sentence = el("p", detail);
  const graph = el("div", "", { className: "graph" });
  const sheet = el("div", "", { className: "print", inert: true, ariaHidden: "true" }, [heading, sentence, graph]);
  sheet.dataset.mode = scene.mode;
  document.body.append(sheet);
  try {
    const view = new GraphView(graph, true);
    view.showStill(scene);
    const area = sheet.getBoundingClientRect();
    const canvas = el("canvas", "", { width: WIDTH * SCALE, height: Math.ceil(area.height) * SCALE });
    const pen = canvas.getContext("2d");
    pen.scale(SCALE, SCALE);
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, WIDTH, area.height);
    writeLines(pen, heading, area);
    writeLines(pen, sentence, area);
    for (const shape of view.svg.querySelectorAll("rect, circle, path, text, image")) await drawShape(pen, shape, area);
    return canvas;
  } finally {
    sheet.remove();
  }
}

/** A paragraph, with the line breaks the browser chose for it. */
function writeLines(pen, paragraph, area) {
  const text = paragraph.firstChild;
  const style = getComputedStyle(paragraph);
  pen.font = fontOf(style);
  pen.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  pen.fillStyle = style.color;
  pen.textAlign = "left";
  pen.textBaseline = "middle";
  const range = document.createRange();
  const lines = new Map(); // The words of each line, by the height they stand at.
  for (const { 0: word, index } of text.textContent.matchAll(/\S+\s*/g)) {
    range.setStart(text, index);
    range.setEnd(text, index + word.trimEnd().length);
    const at = range.getClientRects()[0];
    const y = at.top + at.height / 2 - area.top;
    lines.set(y, (lines.get(y) || "") + word);
  }
  for (const [y, words] of lines) pen.fillText(words, MARGIN, y);
}

const fontOf = (style) => `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
const number = (shape, name) => Number(shape.getAttribute(name)) || 0;

/** How visible a shape is, with everything it is in. 0 for a hidden one. */
function opacityOf(shape) {
  let opacity = 1;
  for (let part = shape; part && !part.matches(".graph"); part = part.parentElement) {
    const style = getComputedStyle(part);
    if (style.display === "none") return 0;
    opacity *= Number(style.opacity);
  }
  return opacity;
}

async function drawShape(pen, shape, area) {
  const opacity = opacityOf(shape);
  if (opacity < 0.01) return;
  const style = getComputedStyle(shape);
  const place = shape.getScreenCTM(); // From the shape's own numbers to the window.
  pen.save();
  pen.globalAlpha = opacity;
  pen.translate(-area.left, -area.top);
  pen.transform(place.a, place.b, place.c, place.d, place.e, place.f);
  if (shape.matches("text")) writeText(pen, shape, style);
  else if (shape.matches("image")) {
    const image = new Image();
    image.src = shape.getAttribute("href");
    await image.decode();
    pen.drawImage(image, number(shape, "x"), number(shape, "y"), number(shape, "width"), number(shape, "height"));
  } else paint(pen, outlineOf(shape), style);
  pen.restore();
}

function outlineOf(shape) {
  if (shape.matches("path")) return new Path2D(shape.getAttribute("d"));
  const outline = new Path2D();
  if (shape.matches("circle")) outline.arc(number(shape, "cx"), number(shape, "cy"), number(shape, "r"), 0, 2 * Math.PI);
  else outline.roundRect(number(shape, "x"), number(shape, "y"), number(shape, "width"), number(shape, "height"), number(shape, "rx"));
  return outline;
}

function paint(pen, outline, style) {
  if (style.fill !== "none") {
    pen.fillStyle = style.fill;
    pen.fill(outline);
  }
  if (style.stroke !== "none") {
    setLine(pen, style);
    pen.stroke(outline);
  }
}

function setLine(pen, style) {
  pen.strokeStyle = style.stroke;
  pen.lineWidth = parseFloat(style.strokeWidth);
  pen.lineCap = style.strokeLinecap;
  pen.lineJoin = style.strokeLinejoin;
  pen.setLineDash(style.strokeDasharray === "none" ? [] : style.strokeDasharray.split(/[\s,]+/).map(parseFloat));
}

/** One line of text, or one for each tspan. */
function writeText(pen, shape, style) {
  pen.font = fontOf(style);
  pen.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
  pen.textAlign = style.textAnchor === "middle" ? "center" : "left";
  pen.textBaseline = "alphabetic";
  for (const line of shape.children.length ? shape.children : [shape]) {
    const at = [line.textContent, number(line, "x"), number(line, "y")];
    if (style.stroke !== "none") {
      setLine(pen, style);
      pen.strokeText(...at);
    }
    pen.fillStyle = style.fill;
    pen.fillText(...at);
  }
}
