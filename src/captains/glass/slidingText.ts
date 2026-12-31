/** Text that doesn't fit slides sideways while its row is hovered or focused, then slides back. */
export const GLIDE_WAIT_MS = 450;
const PAUSE_MS = 1300;
const RETURN_MS = 380;
/** Pixels a second, a comfortable reading pace. */
const SPEED = 48;

interface Run {
  readonly outward: boolean;
  frame: number;
  timer: number;
}

const running = new Map<HTMLElement, Run>();
let hovered: HTMLElement | null = null;

const isStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const glidesIn = (host: Element) => host.querySelectorAll<HTMLElement>("[data-glide]");
const hostOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>("[data-glide-host]") : null;
const hiddenWidth = (text: HTMLElement) => text.scrollWidth - text.clientWidth;
/** Right-to-left text starts at 0 and scrolls to negative positions. */
const directionOf = (text: HTMLElement) => (getComputedStyle(text).direction === "rtl" ? -1 : 1);

function halt(text: HTMLElement) {
  const run = running.get(text);
  if (!run) return;
  cancelAnimationFrame(run.frame);
  window.clearTimeout(run.timer);
  running.delete(text);
}

function slide(text: HTMLElement, run: Run, step: (elapsed: number) => boolean, done: () => void) {
  const start = performance.now();
  const tick = (now: number) => {
    if (step(Math.max(0, now - start))) run.frame = requestAnimationFrame(tick);
    else done();
  };
  run.frame = requestAnimationFrame(tick);
  running.set(text, run);
}

function goBack(text: HTMLElement) {
  halt(text);
  const from = text.scrollLeft;
  if (from === 0) return;
  if (isStill()) {
    text.scrollLeft = 0;
    return;
  }
  slide(
    text,
    { outward: false, frame: 0, timer: 0 },
    (elapsed) => {
      const progress = Math.min(1, elapsed / RETURN_MS);
      text.scrollLeft = from * (1 - progress) ** 3;
      return progress < 1;
    },
    () => running.delete(text),
  );
}

function goOut(text: HTMLElement) {
  if (hiddenWidth(text) <= 1 || isStill() || running.get(text)?.outward) return;
  halt(text);
  const run: Run = { outward: true, frame: 0, timer: 0 };
  running.set(text, run);
  run.timer = window.setTimeout(() => {
    const far = hiddenWidth(text);
    const direction = directionOf(text);
    const from = Math.abs(text.scrollLeft);
    slide(
      text,
      run,
      (elapsed) => {
        const at = Math.min(far, from + (elapsed / 1000) * SPEED);
        text.scrollLeft = at * direction;
        return at < far;
      },
      () => {
        run.timer = window.setTimeout(() => goBack(text), PAUSE_MS);
      },
    );
  }, GLIDE_WAIT_MS);
}

/** A sideways swipe takes over from the slide, wherever on the row the pointer is. */
function swipe(this: HTMLElement, event: WheelEvent) {
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
  event.preventDefault();
  for (const text of glidesIn(this)) {
    halt(text);
    text.scrollLeft += event.deltaX;
  }
}

function leave() {
  if (!hovered) return;
  hovered.removeEventListener("wheel", swipe);
  glidesIn(hovered).forEach(goBack);
  hovered = null;
}

function enter(host: HTMLElement) {
  hovered = host;
  const texts = [...glidesIn(host)];
  // A listener that can cancel wheel events makes scrolling wait for it, so only rows that need
  // one get it, and only while the pointer is on them.
  if (!texts.some((text) => hiddenWidth(text) > 1)) return;
  host.addEventListener("wheel", swipe, { passive: false });
  texts.forEach(goOut);
}

let isListening = false;

/** One set of listeners serves every row. Runs when the first sliding text is drawn. */
export function listenForGlides() {
  if (isListening) return;
  isListening = true;
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const host = hostOf(event.target);
    if (host === hovered) return;
    leave();
    if (host) enter(host);
  });
  document.documentElement.addEventListener("pointerleave", leave);
  document.addEventListener("focusin", (event) => {
    const host = hostOf(event.target);
    if (host && event.target instanceof Element && event.target.matches(":focus-visible"))
      glidesIn(host).forEach(goOut);
  });
  document.addEventListener("focusout", (event) => {
    const host = hostOf(event.target);
    if (host && host !== hovered && hostOf(event.relatedTarget) !== host)
      glidesIn(host).forEach(goBack);
  });
}
