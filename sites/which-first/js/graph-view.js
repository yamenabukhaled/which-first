// Draws a scene from graph-scene.js as SVG and animates from one scene to the next.
//
// How it works: a "pose" says where everything is (each node's x, y and width; each
// arrow's bend and gap). An animation is a list of poses, and draw() is called for every
// in-between pose. Colors and pulsing are CSS classes in theme.css. An office can also be
// dragged: its offset is added to the pose, and a spring brings it back.
import { edgeKey } from "./graph-scene.js";

const SVG = "http://www.w3.org/2000/svg";
const NODE_HEIGHT = 60;
const EMBLEM = 60; // The width of an office without its name inside.
const UNCUT = 9999; // More room than any name below an office needs.
const SMALL = 500; // A picture narrower than this has no room for names inside the boxes.
const REACH = 130; // How far an office can be dragged from its place, in pixels.
export const MOVE_TIME = 520; // From one line to another, in milliseconds. The step cards use it too.
const LANE = 26; // How far above the offices an owed document travels back.
const LOOP_TIME = 700; // Into or out of a loop: the big move.
export const COLUMN_GAP = 12; // The step cards' gap in theme.css, so each node sits above its card.

function make(tag, attributes = {}, parent = null, text = "") {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  if (text) element.textContent = text;
  parent?.append(element);
  return element;
}

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const between0and1 = (value) => Math.min(1, Math.max(0, value));
const cut = (text, length) => (text.length > length ? `${text.slice(0, Math.max(1, length - 1))}…` : text);

// ---- Poses -------------------------------------------------------------------------

/** Do the step cards stand below each other? The same width as in theme.css. */
const cardsStack = () => matchMedia("(max-width: 760px)").matches;

/** Points around a ring, clockwise from the top. Two points sit side by side. */
function ringPoints(count) {
  const start = count === 2 ? Math.PI : -Math.PI / 2;
  return Array.from({ length: count }, (_, i) => ({ x: Math.cos(start + (2 * Math.PI * i) / count), y: Math.sin(start + (2 * Math.PI * i) / count) }));
}

/** The ring on a phone: emblems with their names below, so that names are not cut. */
function smallRingPose({ nodes, edges }, width) {
  const count = nodes.length;
  const points = ringPoints(count);
  const spread = Math.min(150, width / 2 - 72); // Leaves room for half a name at each side.
  const widest = Math.max(...points.map((point) => Math.abs(point.x))) || 1;
  const [low, high] = [Math.min(...points.map((point) => point.y)), Math.max(...points.map((point) => point.y))];
  const flat = high - low < 0.01; // One or two offices.
  const [top, bottom] = flat ? [124, 124] : [38, count === 3 ? 250 : 300];
  const fit = count === 5 ? 116 : 138; // The longest name, in pixels.
  const places = new Map(nodes.map((node, i) => [node.id, {
    x: width / 2 + (points[i].x / widest) * spread,
    y: flat ? top : mix(top, bottom, (points[i].y - low) / (high - low)),
    w: EMBLEM, r: 16, text: 0, below: 1, fit, opacity: 1,
  }]));
  return {
    height: bottom + (count === 2 ? 122 : nodes.some((node) => node.caption ?? node.subtitle) ? 84 : 66),
    nodes: places,
    edges: new Map(edges.map((edge) => {
      const [a, b] = [places.get(edge.from), places.get(edge.to)];
      // Names stand below the two lowest offices, so the arrow between them is straight, with its label above.
      const lowest = !flat && Math.min(a.y, b.y) > bottom - 1;
      const lift = lowest ? (Math.abs(a.x - b.x) < 170 ? -56 : -34) : 0;
      return [edgeKey(edge), { bend: lowest || count === 1 ? 0 : flat ? 86 : 38, lift, gap: 0, lane: 0, opacity: 1 }];
    })),
  };
}

/** Nodes around a ring, clockwise from the top. */
function ringPose({ nodes, edges }, width) {
  const count = nodes.length;
  if (width < SMALL && count <= 5) return smallRingPose({ nodes, edges }, width);
  const bend = count === 1 ? 0 : width < 700 ? 52 : 34; // On a narrow graph, labels go below the nodes.
  const flat = count < 3; // One or two offices stand on one line, so they need less height.
  const height = flat ? 160 : (count > 5 ? 390 : window.innerHeight < 800 ? 236 : 300) + bend;
  const w = Math.max(56, Math.min(236, width * (count > 5 ? 0.24 : 0.33)));
  const points = ringPoints(count);
  const spread = Math.min(360, width / 2 - w / 2 - 14);
  const widest = Math.max(...points.map((point) => Math.abs(point.x))) || 1;
  const [low, high] = [Math.min(...points.map((point) => point.y)), Math.max(...points.map((point) => point.y))];
  const [top, bottom] = [44, height - 24 - bend];
  return {
    height,
    nodes: new Map(nodes.map((node, i) => [node.id, {
      x: width / 2 + (points[i].x / widest) * spread,
      y: flat ? (count === 1 ? 112 : 80) : mix(top, bottom, (points[i].y - low) / (high - low)),
      w, r: 16, text: 1, below: 0, fit: UNCUT, opacity: 1,
    }])),
    edges: new Map(edges.map((edge) => [edgeKey(edge), { bend, lift: 0, gap: 0, lane: 0, opacity: 1 }])),
  };
}

/** Emblems in a straight line, one above each step card, with their names below. */
function linePose({ nodes, edges }, width) {
  const column = (width + COLUMN_GAP) / nodes.length;
  const place = new Map(nodes.map((node, i) => [node.id, i]));
  // An arrow that skips an office goes over it, so it needs room above.
  const skips = edges.some((edge) => !edge.promise && place.get(edge.to) - place.get(edge.from) !== 1);
  // Owed documents travel back above everything else, each in its own lane.
  const promises = edges.filter((edge) => edge.promise);
  const y = (skips ? 78 : 50) + promises.length * LANE;
  return {
    height: y + (nodes.some((node) => node.caption ?? node.subtitle) ? 84 : 66),
    nodes: new Map(nodes.map((node, i) => [node.id, { x: column * (i + 0.5) - COLUMN_GAP / 2, y, w: EMBLEM, r: 16, text: 0, below: 1, fit: UNCUT, opacity: 1 }])),
    edges: new Map(edges.map((edge) => {
      if (edge.promise) return [edgeKey(edge), { bend: 0, lift: 0, gap: 0, lane: LANE * (promises.indexOf(edge) + 1) + (skips ? 28 : 0), opacity: 1 }];
      const neighbors = place.get(edge.to) - place.get(edge.from) === 1;
      return [edgeKey(edge), { bend: neighbors ? 0 : 56, lift: neighbors ? -20 : 0, gap: 0, lane: 0, opacity: 1 }];
    })),
  };
}

/** Named nodes side by side, with no arrows: something is missing. */
function rowPose({ nodes }, width) {
  const column = width / Math.max(1, nodes.length);
  return {
    height: 108,
    nodes: new Map(nodes.map((node, i) => [node.id, { x: column * (i + 0.5), y: 50, w: Math.max(56, Math.min(236, column - 12)), r: 16, text: 1, below: 0, fit: UNCUT, opacity: 1 }])),
    edges: new Map(),
  };
}

/** Where the cards stack, a line would not stand above them. So the picture folds away and leaves the cards. */
function lineOrNothing(picture, width) {
  return cardsStack() ? { height: 0, nodes: new Map(), edges: new Map() } : linePose(picture, width);
}

const POSES = { loop: ringPose, path: lineOrNothing, owed: lineOrNothing, done: lineOrNothing, stuck: rowPose };

/**
 * The pose between two poses. Things in only one of them fade in place: the old ones leave
 * in the first part of the move and the new ones arrive in the last part.
 */
function between(a, b, t) {
  const blend = (from, to) => {
    const result = new Map();
    for (const key of new Set([...from.keys(), ...to.keys()])) {
      const start = from.get(key) || { ...to.get(key), opacity: 0 };
      const end = to.get(key) || { ...from.get(key), opacity: 0 };
      const at = Object.fromEntries(Object.keys(end).map((name) => [name, mix(start[name], end[name], t)]));
      // Offices that swap places pass each other, so their names step back on the way.
      if (Math.abs(end.x - start.x) > 40 && start.below && end.below) at.below *= 1 - 0.9 * Math.sin(Math.PI * t);
      if (!to.has(key)) at.opacity = start.opacity * (1 - between0and1(t / 0.45));
      if (!from.has(key)) at.opacity = end.opacity * between0and1((t - 0.45) / 0.55);
      result.set(key, at);
    }
    return result;
  };
  return { height: mix(a.height, b.height, t), nodes: blend(a.nodes, b.nodes), edges: blend(a.edges, b.edges) };
}

// ---- Arrow geometry ----------------------------------------------------------------

/** The visible part of a curved arrow between two node boxes, or null if they touch. */
function arrowShape(a, b, bend) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length = Math.hypot(dx, dy) || 1;
  // The control point of a quadratic curve, pushed to the outside of a clockwise ring.
  const c = { x: (a.x + b.x) / 2 + (dy / length) * bend * 2, y: (a.y + b.y) / 2 - (dx / length) * bend * 2 };
  // The point where three weights meet. With s = t it is the point on the curve at t.
  const at = (s, t = s) => ({
    x: (1 - s) * (1 - t) * a.x + ((1 - s) * t + s * (1 - t)) * c.x + s * t * b.x,
    y: (1 - s) * (1 - t) * a.y + ((1 - s) * t + s * (1 - t)) * c.y + s * t * b.y,
  });
  const inside = (point, box, space) => Math.abs(point.x - box.x) < box.w / 2 + space && Math.abs(point.y - box.y) < NODE_HEIGHT / 2 + space;
  let start = 0;
  let end = 1;
  while (start < 1 && inside(at(start), a, 4)) start += 0.01;
  while (end > 0 && inside(at(end), b, 10)) end -= 0.01;
  if (end - start < 0.03) return null;
  const piece = (s, t) => {
    const [p, q, r] = [at(s), at(s, t), at(t)];
    return `M${p.x} ${p.y}Q${q.x} ${q.y} ${r.x} ${r.y}`;
  };
  const tip = at(end);
  const back = at(end - 0.02);
  return {
    middle: at((start + end) / 2),
    head: { ...tip, angle: (Math.atan2(tip.y - back.y, tip.x - back.x) * 180) / Math.PI },
    /** The line, with a hole of the given share (0 to 1) growing from its middle. */
    line: (gap) => {
      if (gap <= 0) return piece(start, end);
      const half = ((end - start) / 2) * (1 - gap);
      return half < 0.005 ? "" : piece(start, start + half) + piece(end - half, end);
    },
  };
}

/** An office that asks for a document it issues itself: a small loop above its box. */
function selfShape(a) {
  const y = a.y - NODE_HEIGHT / 2;
  return {
    middle: { x: a.x, y: y - 52 },
    head: { x: a.x + 24, y: y - 8, angle: 105 },
    line: () => `M${a.x - 24} ${y - 4}C${a.x - 60} ${y - 70} ${a.x + 60} ${y - 70} ${a.x + 24} ${y - 8}`,
  };
}

/** An owed document: up from the office that issues it, back along its lane, and down. */
function laneShape(a, b, lane) {
  const [from, to] = [a.y - NODE_HEIGHT / 2 - 4, b.y - NODE_HEIGHT / 2 - 10];
  const top = Math.min(a.y, b.y) - NODE_HEIGHT / 2 - lane;
  const side = Math.sign(b.x - a.x) || 1;
  const r = Math.min(12, Math.abs(b.x - a.x) / 2, Math.max(0, Math.min(from, to) - top));
  return {
    middle: { x: (a.x + b.x) / 2, y: top },
    head: { x: b.x, y: to + 4, angle: 90 },
    line: () => `M${a.x} ${from}V${top + r}Q${a.x} ${top} ${a.x + side * r} ${top}H${b.x - side * r}Q${b.x} ${top} ${b.x} ${top + r}V${to}`,
  };
}

// ---- The view ----------------------------------------------------------------------

export class GraphView {
  /**
   * @param {HTMLElement} box An empty element. It gets the SVG.
   * @param {boolean} forPrint Always draw the line, also on a phone, where the page has cards instead.
   */
  constructor(box, forPrint = false) {
    this.box = box;
    this.poses = forPrint ? { ...POSES, path: linePose } : POSES;
    this.svg = make("svg", { role: "img" });
    this.edgeLayer = make("g", {}, this.svg);
    this.labelLayer = make("g", {}, this.svg);
    this.nodeLayer = make("g", {}, this.svg); // Last, so number badges stay on top.
    box.replaceChildren(this.svg);
    this.nodes = new Map(); // Drawn parts by node id.
    this.edges = new Map(); // Drawn parts by edgeKey().
    this.scene = null;
    this.pose = null;
    this.frame = 0;
    this.offsets = new Map(); // How far each dragged office is from its place.
    this.springFrame = 0;
    this.onHover = () => {}; // Called with a node id, or null.
    this.svg.addEventListener("pointerover", (event) => {
      if (!this.dragging) this.onHover(event.target.closest(".node")?.dataset.id || null);
    });
    this.svg.addEventListener("pointerleave", () => { if (!this.dragging) this.onHover(null); });
    this.svg.addEventListener("pointerdown", (event) => this.grab(event));
    new ResizeObserver(() => {
      if (this.scene && this.box.clientWidth && this.box.clientWidth !== this.width) this.finish();
    }).observe(box);
    // Labels are measured. When the web font arrives late, measure them again.
    document.fonts?.addEventListener("loadingdone", () => { if (this.scene && !this.frame) this.finish(); });
  }

  /** Will this scene start from its loop? Only if a loop, or nothing yet, is on screen. */
  breaksLoop(scene) {
    return Boolean(scene.loop) && (!this.scene || this.scene.mode === "loop");
  }

  /**
   * Show a scene. Going from a loop to a path plays in three parts: the loop, the arrow
   * snapping, then the line. Any other change goes straight from what is on screen now,
   * even in the middle of a move. Everything played comes from the scene.
   *
   * @param {object} scene From graph-scene.js.
   */
  show(scene) {
    const breaksLoop = this.breaksLoop(scene);
    const time = [scene.mode, this.scene?.mode].includes("loop") ? LOOP_TIME : MOVE_TIME;
    const alreadyThere = Boolean(this.scene) && !this.frame; // The loop is on screen, and still.
    this.scene = scene;
    this.width = this.box.clientWidth || 800;
    this.box.dataset.mode = scene.mode;
    this.svg.setAttribute("aria-label", GraphView.describe(scene));
    cancelAnimationFrame(this.frame);
    if (document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.finish();
      return;
    }
    const last = { picture: scene, tone: scene.mode, pose: this.poses[scene.mode](scene, this.width), time };
    const parts = [last];
    if (breaksLoop) {
      const ring = ringPose(scene.loop, this.width);
      const snapped = { ...ring, edges: new Map(ring.edges) };
      for (const key of scene.broken) snapped.edges.set(key, { ...ring.edges.get(key), gap: 1 });
      parts.unshift(
        { picture: scene.loop, tone: "loop", pose: ring, time: alreadyThere ? 120 : 750 },
        { picture: scene.loop, tone: "snap", pose: snapped, time: 560, broken: scene.broken },
      );
      last.broken = scene.broken;
    }
    this.play(parts);
  }

  /** Show a scene at once, with no animation. */
  showStill(scene) {
    this.scene = scene;
    this.box.dataset.mode = scene.mode;
    this.finish();
  }

  /** Jump to the end of the current scene. */
  finish() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.width = this.box.clientWidth || 800;
    this.pose = this.poses[this.scene.mode](this.scene, this.width);
    this.dress({ picture: this.scene, tone: this.scene.mode });
    this.sweep();
    this.draw(this.pose);
  }

  play([part, ...rest]) {
    const from = this.pose || { height: part.pose.height, nodes: new Map(), edges: new Map() };
    // A snapped arrow is gone. Start it from nothing if a later scene needs it again.
    for (const [key, edge] of from.edges) if (edge.gap >= 1) from.edges.set(key, { ...edge, opacity: 0 });
    this.dress(part);
    let began = null;
    const step = (now) => {
      began ??= now;
      const t = Math.min(1, (now - began) / part.time);
      this.pose = between(from, part.pose, ease(t));
      this.draw(this.pose);
      if (t < 1) this.frame = requestAnimationFrame(step);
      else if (rest.length) this.play(rest);
      else {
        this.frame = 0;
        this.pose = part.pose;
        this.sweep();
      }
    };
    this.frame = requestAnimationFrame(step);
  }

  /** Create missing parts and set each part's text and CSS classes for this stage. */
  dress({ picture, tone, broken = [] }) {
    this.box.dataset.phase = tone;
    for (const node of picture.nodes) {
      if (!this.nodes.has(node.id)) this.nodes.set(node.id, this.makeNode(node));
      const parts = this.nodes.get(node.id);
      parts.group.setAttribute("class", `node ${node.state}`);
      parts.info = node;
      parts.badge.textContent = node.badge;
      parts.badgeGroup.style.display = node.badge ? "" : "none";
      parts.name.textContent = node.title;
      parts.action.textContent = node.subtitle;
      // The same words in the same font as inside the box, so draw() knows how much fits there.
      parts.letterWidths = [parts.name, parts.action].map((text) => (text.getComputedTextLength() / text.textContent.length) || 7);
    }
    for (const edge of picture.edges) {
      const key = edgeKey(edge);
      if (!this.edges.has(key)) this.edges.set(key, this.makeEdge(edge));
      const parts = this.edges.get(key);
      parts.promise = Boolean(edge.promise); // The arrow that snapped comes back as one.
      this.writeLabel(parts, cut(edge.label, 32));
    }
    for (const [key, parts] of this.edges) {
      const state = parts.promise ? "promise" : broken.includes(key) ? "broken" : tone === "loop" ? "waiting" : "flowing";
      parts.group.setAttribute("class", `edge ${state}`);
      parts.label.setAttribute("class", `edge-label ${state}`);
      GraphView.fitLabel(parts); // Again each time, because the web font may have arrived.
    }
  }

  /** Remove parts that the current scene does not use. */
  sweep() {
    const nodeIds = new Set(this.scene.nodes.map((node) => node.id));
    const keys = new Set(this.scene.edges.map(edgeKey));
    for (const [id, parts] of this.nodes) if (!nodeIds.has(id)) { parts.place.remove(); this.nodes.delete(id); this.offsets.delete(id); }
    for (const [key, parts] of this.edges) if (!keys.has(key)) { parts.group.remove(); parts.label.remove(); this.edges.delete(key); }
  }

  makeNode(node) {
    const place = make("g", {}, this.nodeLayer); // Moved by draw(). The group in it is styled by CSS.
    const group = make("g", { "data-id": node.id }, place);
    const halo = make("rect", { class: "halo", height: NODE_HEIGHT + 12, y: -NODE_HEIGHT / 2 - 6 }, group);
    const box = make("rect", { class: "box", height: NODE_HEIGHT, y: -NODE_HEIGHT / 2 }, group);
    let logo;
    if (node.logo) logo = make("image", { href: node.logo, width: 36, height: 36, y: -18 }, group);
    else {
      logo = make("svg", { width: 36, height: 36, y: -18 }, group);
      make("circle", { class: "letter-back", cx: 18, cy: 18, r: 18 }, logo);
      make("text", { class: "letter", x: 18, y: 24, "text-anchor": "middle" }, logo, node.title.slice(0, 1).toUpperCase());
    }
    const title = make("text", { class: "title", y: -3 }, group);
    const subtitle = make("text", { class: "subtitle", y: 14 }, group);
    const badgeGroup = make("g", { class: "badge" }, group);
    make("circle", { r: 11 }, badgeGroup);
    const badge = make("text", { y: 4.5, "text-anchor": "middle" }, badgeGroup);
    const caption = make("g", { class: "caption" }, group); // Shown instead of the text inside.
    // Each line is there twice: its white outline, then the words. As one element, Safari lets the outline of a letter cover the letter before it.
    const line = (kind, y) => ["outline ", ""].map((outline) => make("text", { class: outline + kind, y: NODE_HEIGHT / 2 + y, "text-anchor": "middle" }, caption));
    const [nameOutline, name] = line("title", 22);
    const [actionOutline, action] = line("subtitle", 40);
    return { place, group, halo, box, logo, title, subtitle, badge, badgeGroup, caption, name, nameOutline, action, actionOutline, info: node };
  }

  makeEdge(edge) {
    const group = make("g", {}, this.edgeLayer);
    const line = make("path", { class: "line" }, group);
    const pulse = make("path", { class: "pulse" }, group);
    const head = make("path", { class: "head", d: "M1 0L-9 -6L-9 6Z" }, group);
    const label = make("g", { class: "edge-label" }, this.labelLayer); // The class sets the font measured below.
    const back = make("rect", { rx: 12 }, label);
    const text = make("text", { y: 4, "text-anchor": "middle" }, label);
    return { group, line, pulse, head, label, back, text, wide: 0, from: edge.from, to: edge.to };
  }

  /** A document's name on its arrow. In a small picture a long one takes two lines. */
  writeLabel({ text }, words) {
    const fromMiddle = (index) => Math.abs(index - words.length / 2);
    const [space] = [...words.matchAll(/ /g)].map((match) => match.index).sort((a, b) => fromMiddle(a) - fromMiddle(b));
    if (this.width >= SMALL || words.length < 15 || !space) {
      text.textContent = words;
      return;
    }
    text.replaceChildren();
    make("tspan", { x: 0, y: -4 }, text, words.slice(0, space));
    make("tspan", { x: 0, y: 12 }, text, words.slice(space + 1));
  }

  /** Make the label's background as large as its words. */
  static fitLabel(parts) {
    const { back, text } = parts;
    const lines = text.children.length ? [...text.children] : [text];
    parts.wide = Math.max(...lines.map((line) => line.getComputedTextLength() || line.textContent.length * 6.6)) + 22;
    const height = lines.length > 1 ? 40 : 24;
    for (const [name, value] of Object.entries({ width: parts.wide, x: -parts.wide / 2, height, y: -height / 2 })) back.setAttribute(name, value);
  }

  /** Mark one node and its arrows. Null marks nothing. */
  highlight(id) {
    for (const [key, parts] of this.nodes) parts.group.toggleAttribute("data-linked", key === id);
    for (const parts of this.edges.values()) parts.group.toggleAttribute("data-linked", id !== null && (parts.from === id || parts.to === id));
  }

  /** Where a node is in the box, for something drawn next to it. */
  placeOf(id) {
    const { x, y } = this.pose.nodes.get(id);
    return { x, top: y - NODE_HEIGHT / 2, bottom: y + NODE_HEIGHT / 2, upper: y < this.pose.height / 2 };
  }

  // ---- Dragging

  /** Hold an office with the mouse. It follows, with more resistance further out. */
  grab(event) {
    const group = event.target.closest(".node");
    // On a touch screen the same gesture scrolls the page.
    if (!group || event.button !== 0 || event.pointerType === "touch" || this.dragging) return;
    event.preventDefault();
    const { id } = group.dataset;
    const offset = this.offsets.get(id) || { x: 0, y: 0, speedX: 0, speedY: 0 };
    this.offsets.set(id, offset);
    // Undo the resistance, so catching an office on its way back does not make it jump.
    const pulled = Math.min(REACH * 0.95, Math.hypot(offset.x, offset.y));
    const undo = REACH / (REACH - pulled);
    const start = { x: event.clientX - offset.x * undo, y: event.clientY - offset.y * undo };
    this.dragging = id;
    this.svg.setPointerCapture(event.pointerId);
    let last = { x: offset.x, y: offset.y, time: event.timeStamp };
    let moved = false;
    const move = (at) => {
      const [dx, dy] = [at.clientX - start.x, at.clientY - start.y];
      if (!moved && Math.hypot(at.clientX - event.clientX, at.clientY - event.clientY) < 4) return;
      if (!moved) this.onHover(null);
      moved = true;
      group.toggleAttribute("data-dragged", true);
      const share = REACH / (REACH + Math.hypot(dx, dy));
      [offset.x, offset.y] = [dx * share, dy * share];
      const time = Math.max(8, at.timeStamp - last.time) / 1000;
      [offset.speedX, offset.speedY] = [(offset.x - last.x) / time, (offset.y - last.y) / time];
      last = { x: offset.x, y: offset.y, time: at.timeStamp };
      this.draw(this.pose);
    };
    const release = (at) => {
      this.svg.removeEventListener("pointermove", move);
      this.svg.removeEventListener("pointerup", release);
      this.svg.removeEventListener("pointercancel", release);
      group.toggleAttribute("data-dragged", false);
      this.dragging = null;
      if (at.timeStamp - last.time > 80) [offset.speedX, offset.speedY] = [0, 0]; // Held still first.
      this.springBack();
    };
    offset.speedX = 0;
    offset.speedY = 0;
    this.svg.addEventListener("pointermove", move);
    this.svg.addEventListener("pointerup", release);
    this.svg.addEventListener("pointercancel", release);
  }

  /** Bring every released office back to its place, starting at the speed it was let go with. */
  springBack() {
    cancelAnimationFrame(this.springFrame);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const id of this.offsets.keys()) if (id !== this.dragging) this.offsets.delete(id);
      this.draw(this.pose);
      return;
    }
    let before = performance.now();
    const step = (now) => {
      const time = Math.min(0.032, Math.max(0, now - before) / 1000);
      before = now;
      for (const [id, offset] of this.offsets) {
        if (id === this.dragging) continue;
        // Small steps keep the spring stable on a slow screen.
        for (let i = 0; i < 4; i += 1) {
          offset.speedX += (-260 * offset.x - 21 * offset.speedX) * (time / 4);
          offset.speedY += (-260 * offset.y - 21 * offset.speedY) * (time / 4);
          offset.x += offset.speedX * (time / 4);
          offset.y += offset.speedY * (time / 4);
        }
        if (Math.hypot(offset.x, offset.y) < 0.3 && Math.hypot(offset.speedX, offset.speedY) < 4) this.offsets.delete(id);
      }
      this.draw(this.pose);
      if ([...this.offsets.keys()].some((id) => id !== this.dragging)) this.springFrame = requestAnimationFrame(step);
    };
    this.springFrame = requestAnimationFrame(step);
  }

  draw(pose) {
    this.svg.setAttribute("viewBox", `0 0 ${this.width} ${pose.height}`);
    this.svg.style.height = `${pose.height}px`;
    this.svg.style.visibility = pose.height ? "" : "hidden"; // Folded away, it must not catch a tap.
    const places = new Map([...pose.nodes].map(([id, at]) => {
      const offset = this.offsets.get(id);
      return [id, offset ? { ...at, x: at.x + offset.x, y: at.y + offset.y } : at];
    }));
    for (const [id, at] of places) {
      const parts = this.nodes.get(id);
      if (!parts) continue;
      parts.place.setAttribute("transform", `translate(${at.x} ${at.y})`);
      parts.place.style.opacity = at.opacity;
      parts.caption.style.opacity = at.below;
      parts.name.textContent = cut(parts.info.title, Math.floor(at.fit / parts.letterWidths[0]));
      parts.action.textContent = cut(parts.info.caption ?? parts.info.subtitle, Math.floor(at.fit / parts.letterWidths[1])); // Shown below the emblem.
      parts.nameOutline.textContent = parts.name.textContent;
      parts.actionOutline.textContent = parts.action.textContent;
      const left = -at.w / 2;
      for (const [rect, extra] of [[parts.box, 0], [parts.halo, 6]]) {
        rect.setAttribute("x", left - extra);
        rect.setAttribute("width", at.w + extra * 2);
        rect.setAttribute("rx", at.r + extra);
      }
      parts.logo.setAttribute("x", left + 12);
      for (const [text, value, letterWidth] of [[parts.title, parts.info.title, parts.letterWidths[0]], [parts.subtitle, parts.info.subtitle, parts.letterWidths[1]]]) {
        const letters = Math.floor((at.w - 72) / letterWidth);
        text.setAttribute("x", left + 60);
        text.textContent = letters > 3 ? cut(value, letters) : "";
        text.style.opacity = at.text;
      }
      parts.badgeGroup.setAttribute("transform", `translate(${at.w / 2 - 3} ${-NODE_HEIGHT / 2 + 3})`);
    }
    for (const [key, at] of pose.edges) {
      const parts = this.edges.get(key);
      if (!parts) continue;
      const [a, b] = [places.get(parts.from), places.get(parts.to)];
      const shape = a && b && (parts.promise ? laneShape(a, b, at.lane) : parts.from === parts.to ? selfShape(a) : arrowShape(a, b, at.bend));
      const opacity = shape ? at.opacity * (1 - at.gap ** 3) : 0;
      parts.group.style.opacity = opacity;
      parts.label.style.opacity = opacity;
      if (!shape) continue;
      parts.line.setAttribute("d", shape.line(at.gap));
      parts.pulse.setAttribute("d", shape.line(at.gap));
      parts.head.setAttribute("transform", `translate(${shape.head.x} ${shape.head.y}) rotate(${shape.head.angle})`);
      const size = 1 + at.gap * 0.15;
      // In a small picture a long label could reach over the edge.
      const room = Math.min(this.width / 2, (parts.wide * size) / 2 + 4);
      const x = this.width < SMALL ? Math.min(this.width - room, Math.max(room, shape.middle.x)) : shape.middle.x;
      parts.label.setAttribute("transform", `translate(${x} ${shape.middle.y + at.lift}) scale(${size})`);
    }
  }

  /** The picture in words, for screen readers. */
  static describe(scene) {
    const name = (id) => scene.nodes.find((node) => node.id === id)?.title || id;
    const arrows = scene.edges.map((edge) => (edge.promise
      ? `${edge.paper} from ${name(edge.from)} goes back to ${name(edge.to)}. ${edge.label}`
      : `${name(edge.to)} needs ${edge.label} from ${name(edge.from)}`));
    const order = scene.mode === "path" ? [`Order: ${scene.nodes.map((node) => `${node.title}, ${node.subtitle}`).join("; then ")}`] : [];
    return [scene.title, ...order, ...arrows].join(". ");
  }
}
