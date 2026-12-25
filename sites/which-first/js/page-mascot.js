// The mascot in the planner's picture. PageMascot keeps the visitor company:
// it looks around, dozes off when nobody does anything, and wakes when somebody does.
// StageMascot adds the picture. It lives through the loop with the visitor.
import { idleTimeLeft, keepPose, Mascot, REACTIONS } from "./mascot.js";

const REST_AFTER = 20000; // How long nobody has done anything before it gets sleepy.
const DROWSY_TIME = 4000; // As m-sink and m-droop in theme.css.
const TRAVEL_TIME = 900; // From one place in the picture to the other.

class PageMascot {
  /** @param {Element} spot The empty element that it lives in. */
  constructor(spot) {
    this.spot = spot;
    this.twin = Mascot.twin("calm");
    this.timer = 0; // Runs out when the next mood is due.
    spot.append(this.twin);
    for (const type of ["pointerdown", "pointermove", "keydown", "scroll"]) document.addEventListener(type, () => this.notice(), { passive: true });
    this.twin.addEventListener("click", () => { if (this.mood === "calm") this.play("happy"); });
    this.relax();
  }

  get mood() {
    return this.twin.dataset.mood;
  }

  show(mood) {
    keepPose(this.twin); // Each move starts where the last one was, so that it never jumps.
    this.twin.dataset.mood = mood;
  }

  after(time, next) {
    clearTimeout(this.timer);
    this.timer = setTimeout(next, time);
  }

  /** Play some moods one after another, then relax. */
  play(mood, ...rest) {
    this.show(mood);
    this.after(REACTIONS[mood], () => (rest.length ? this.play(...rest) : this.relax()));
  }

  /** Look around. With nothing going on, get sleepy and fall asleep. */
  relax() {
    if (this.mood !== "calm") this.show("calm");
    this.after(REST_AFTER, () => this.after(idleTimeLeft(this.twin), () => {
      this.show("drowsy");
      this.after(DROWSY_TIME, () => this.show("sleeping"));
    }));
  }

  /** The visitor did something. */
  notice() {
    if (this.mood === "calm") this.relax(); // Starts the time again.
    if (["drowsy", "sleeping"].includes(this.mood)) this.play("waking");
  }
}

export class StageMascot extends PageMascot {
  /** @param {Element} graph The picture. graph-view.js writes in data-phase what it is playing. */
  constructor(spot, graph) {
    super(spot);
    this.graph = graph;
    this.phase = "";
    this.last = null; // Where it stood in the loop, from the picture's corner.
    new MutationObserver(() => this.follow()).observe(graph, { attributes: true, attributeFilter: ["data-mode", "data-phase"] });
    // On a phone the picture is gone as soon as the loop breaks, so remember the place.
    new ResizeObserver(() => { if (spot.dataset.place === "center" && graph.checkVisibility()) this.last = this.where(); }).observe(graph);
  }

  /** Feel what the picture shows: stuck in a loop, free when it breaks, glad when all is done. */
  follow() {
    const before = this.phase;
    const { phase } = this.graph.dataset;
    this.moveTo(["loop", "snap"].includes(phase) && this.graph.checkVisibility() ? "center" : "corner");
    if (phase === before) return;
    this.phase = phase;
    if (phase === "loop") {
      clearTimeout(this.timer); // Nobody sleeps in here.
      this.show("stuck");
    } else if (phase === "snap" || (before === "loop" && phase === "path") || (before && phase === "done")) {
      this.play("happy", "shimmy");
    } else if (this.mood === "stuck") {
      this.relax();
    }
  }

  where() {
    const stage = this.spot.parentElement.getBoundingClientRect();
    const { left, top } = this.spot.getBoundingClientRect();
    return { x: left - stage.left, y: top - stage.top };
  }

  /** Go to the other place. It is seen all the way, also when it turns around halfway. */
  moveTo(place) {
    const { spot } = this;
    if (spot.dataset.place === place) return;
    const from = spot.dataset.place && (place === "corner" && !this.graph.checkVisibility() ? this.last : this.where());
    this.travel?.cancel();
    spot.dataset.place = place;
    if (!from || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = this.where();
    this.travel = spot.animate(
      [{ transform: `translate(${from.x - to.x}px, ${from.y - to.y}px)` }, { transform: "none" }],
      { duration: TRAVEL_TIME, easing: "cubic-bezier(0.5, 0, 0.2, 1)" },
    );
  }
}
