// The assistant's mascot: a small sheet of paper with a folded corner, on two feet.
//
// Its face always follows something real in the chat. This file picks the mood and writes it
// in data-mood; the drawing is in assistant-section.html, and theme.css draws and moves each mood.
const REST_AFTER = 12000; // Without a key it gets sleepy when nobody has done anything for this long.
const DROWSY_TIME = 4000; // How long it takes to fall asleep: m-sink and m-droop in theme.css.
export const REACTIONS = { hello: 1800, waking: 1000, pleased: 1600, happy: 1400, shimmy: 2200, wave: 1800 }; // How long each one plays, in theme.css too.
const PEEK_AFTER = 3000; // After the page opens, once the visitor has seen it.
const PEEK_KEY = "which-first.mascot-peeked"; // Once per visit, not on every page.
const PEEK_ROOM = 56; // Free pixels it needs next to the button. A phone has fewer.
const find = (selector) => document.querySelector(selector);

/** Pick the mood that fits the chat. The first one that is true wins. */
export function moodFor({ state, rest = "sleeping", waiting, working, failed, typing }) {
  if (state === "failed") return "worried"; // The assistant could not load.
  if (state !== "ready") { // No key yet, so it cannot answer. It still keeps the visitor company.
    if (rest !== "awake") return rest; // "drowsy", then "sleeping".
    return typing ? "reading" : "calm";
  }
  if (waiting) return "asking"; // It needs the visitor's yes or no.
  if (working) return "thinking";
  if (failed) return "worried"; // The AI provider answered with an error.
  if (typing) return "reading";
  return "calm";
}

/** Let the next move start from the pose it is in now, so that it never jumps. */
export function keepPose(mascot) {
  for (const part of mascot.querySelectorAll(".m-body, .m-face")) part.style.setProperty("--pose", getComputedStyle(part).transform);
}

/** How long its idle move still takes, in milliseconds. At its end it stands straight. */
export function idleTimeLeft(mascot) {
  const idle = mascot.querySelector(".m-body").getAnimations().find((move) => move.animationName === "m-idle");
  const length = idle?.effect.getTiming().duration;
  return idle ? length - (idle.currentTime % length) : 0;
}

// This is the one in the drawer. page-mascot.js has the ones on the page.
export class Mascot {
  static timer = 0; // Set while a short reaction plays.
  static wasWorking = false;
  static rest = "sleeping"; // Or "awake", or "drowsy" in between.
  static restTimer = 0;

  static start() {
    const watch = new MutationObserver(() => Mascot.update());
    watch.observe(find("#assistant-status"), { attributes: true, attributeFilter: ["data-state"] });
    watch.observe(find("#agent-app"), { subtree: true, childList: true, attributes: true, attributeFilter: ["data-turn-active"] });
    watch.observe(document.body, { childList: true }); // The confirmation dialogs.
    for (const type of ["pointerdown", "input"]) find("#assistant-drawer").addEventListener(type, () => Mascot.wake());
    // It says hello each time the drawer opens, also when it is open already after a reload.
    let open = false;
    const greet = () => {
      const before = open;
      open = document.documentElement.classList.contains("assistant-open");
      if (!open || before) return;
      Mascot.wake();
      if (Mascot.mood() === "calm") Mascot.react("hello");
    };
    new MutationObserver(greet).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    // A small surprise for whoever clicks it. It does nothing else, so it is not a button.
    find("#mascot").addEventListener("click", () => {
      // Pressing on a sleeping mascot has just started to wake it, so that click does no more.
      const busy = ["waking", "happy"].includes(find("#mascot").dataset.mood);
      if (Mascot.mood() === "calm" && !busy) Mascot.react("happy");
    });
    Mascot.update();
    greet();
    setTimeout(() => Mascot.peek(), PEEK_AFTER);
  }

  /** A copy for somewhere on the page. */
  static twin(mood) {
    const twin = find("#mascot").cloneNode(true);
    twin.removeAttribute("id");
    twin.dataset.mood = mood;
    return twin;
  }

  /** On the validator it hangs over the edge of a box, like a hat: quite still, until a click makes it wave. */
  static hang(spot) {
    const twin = Mascot.twin("hat");
    twin.setAttribute("viewBox", "-12 6 80 37"); // Only the part above the edge, with room for the arm.
    spot.append(twin);
    spot.addEventListener("click", () => {
      if (twin.dataset.mood === "wave") return;
      twin.dataset.mood = "wave";
      setTimeout(() => { twin.dataset.mood = "hat"; }, REACTIONS.wave);
    });
  }

  /** Look out from behind the header's button, wave, and go back. Only a hello: it can be missed. */
  static peek() {
    const spot = find(".assistant-spot");
    const room = spot.getBoundingClientRect().left - find(".site-header nav a:last-of-type").getBoundingClientRect().right;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const outside = [...document.querySelectorAll(".mascot-spot")].some((item) => item.checkVisibility());
    if (outside || calm || document.hidden || room < PEEK_ROOM || document.documentElement.classList.contains("assistant-open")) return;
    try {
      if (sessionStorage.getItem(PEEK_KEY)) return;
      sessionStorage.setItem(PEEK_KEY, "1");
    } catch { /* Storage is blocked. It peeks on each page then. */ }
    const twin = Mascot.twin("peek");
    twin.addEventListener("animationend", (event) => {
      if (event.target === twin) twin.remove();
    });
    spot.prepend(twin);
  }

  /** Something happened in the drawer. Stay awake a while longer. */
  static wake() {
    const rested = Mascot.rest !== "awake";
    Mascot.rest = "awake";
    if (rested && Mascot.mood() === "calm") Mascot.react("waking");
    else Mascot.update();
    Mascot.restIn(REST_AFTER, () => {
      Mascot.restIn(idleTimeLeft(find("#mascot")), () => {
        Mascot.setRest("drowsy");
        Mascot.restIn(DROWSY_TIME, () => Mascot.setRest("sleeping"));
      });
    });
  }

  static restIn(time, next) {
    clearTimeout(Mascot.restTimer);
    Mascot.restTimer = setTimeout(next, time);
  }

  static setRest(rest) {
    Mascot.rest = rest;
    Mascot.update();
  }

  static mood() {
    return moodFor({
      state: find("#assistant-status").dataset.state,
      rest: Mascot.rest,
      waiting: Boolean(find("#agent-app .ns-consent-actions, dialog[open]")),
      working: Boolean(find("#agent-app [data-turn-active='true']")),
      failed: Boolean(find("#agent-app .ns-llmbadge.error")),
      typing: Boolean(find("#ns-input")?.value.trim()),
    });
  }

  static update() {
    const mood = Mascot.mood();
    const answered = Mascot.wasWorking && mood === "calm";
    Mascot.wasWorking = mood === "thinking" || mood === "asking";
    if (answered && !Mascot.timer) Mascot.react("pleased");
    // A reaction finishes first, unless the visitor is needed or something went wrong.
    if (Mascot.timer && !["asking", "worried"].includes(mood)) return;
    clearTimeout(Mascot.timer);
    Mascot.timer = 0;
    Mascot.show(mood);
  }

  /** Play a mood for a moment, then go back to the one that fits. */
  static react(mood) {
    clearTimeout(Mascot.timer);
    keepPose(find("#mascot"));
    Mascot.show(mood);
    Mascot.timer = setTimeout(() => {
      Mascot.timer = 0;
      Mascot.update();
    }, REACTIONS[mood]);
  }

  static show(mood) {
    const mascot = find("#mascot");
    if (mascot.dataset.mood !== mood) mascot.dataset.mood = mood;
  }
}
