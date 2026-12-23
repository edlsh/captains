import type { OrchestrationV2TurnItem } from "@t3tools/contracts";

import { isPiTool, isRecord } from "./pi.logic";

/** The same step before, during and after: `click`, `Clicking`, `Clicked`. */
type Verb = readonly [base: string, doing: string, done: string];

const OPEN: Verb = ["open", "Opening", "Opened"];
const CLOSE: Verb = ["close", "Closing", "Closed"];
const READ: Verb = ["read", "Reading", "Read"];
const RUN: Verb = ["run", "Running", "Ran"];
const START: Verb = ["start", "Starting", "Started"];
const WAIT: Verb = ["wait", "Waiting", "Waited"];

const ELEMENT_ACTIONS: Readonly<Record<string, Verb>> = {
  click: ["click", "Clicking", "Clicked"],
  fill: ["fill in", "Filling in", "Filled in"],
  select: ["choose an option in", "Choosing an option in", "Chose an option in"],
  hover: ["hover over", "Hovering over", "Hovered over"],
  upload: ["add a file to", "Adding a file to", "Added a file to"],
};

const PLAIN_ACTIONS: Readonly<Record<string, readonly [Verb, string]>> = {
  start: [START, "the browser"],
  status: [["check", "Checking", "Checked"], "the browser"],
  close: [CLOSE, "the browser"],
  back: [["go", "Going", "Went"], "back"],
  forward: [["go", "Going", "Went"], "forward"],
  reload: [["reload", "Reloading", "Reloaded"], "the page"],
  snapshot: [READ, "the page"],
  result_read: [READ, "more of the page"],
  viewport: [["resize", "Resizing", "Resized"], "the page"],
  ask: [["ask", "Asking", "Asked"], "about the page"],
  scroll: [["scroll", "Scrolling", "Scrolled"], "the page"],
  screenshot: [["take", "Taking", "Took"], "a screenshot"],
  evaluate: [RUN, "a script in the page"],
  tabs: [["list", "Listing", "Listed"], "the tabs"],
  tab_new: [OPEN, "a new tab"],
  tab_select: [["switch", "Switching", "Switched"], "tabs"],
  tab_close: [CLOSE, "a tab"],
  live_view: [OPEN, "the live view"],
  handoff: [["hand", "Handing", "Handed"], "the browser to you"],
  context_create: [["create", "Creating", "Created"], "a browser context"],
  cookie_import: [["import", "Importing", "Imported"], "cookies"],
  cookie_profiles: [["list", "Listing", "Listed"], "browser profiles"],
  har_start: [START, "recording network traffic"],
  har_stop: [["stop", "Stopping", "Stopped"], "recording network traffic"],
};

const quote = (name: string) => `"${name.length > 60 ? `${name.slice(0, 59)}…` : name}"`;

// Selectors can also hold field values, links and IDs, so only the parts that name an element count.
const ELEMENT_NAME =
  /(?:@?\b(?:aria-label|placeholder|title|alt)\s*[~|^$*]?=\s*|normalize-space\(\.?\)\s*(?:=|,)\s*|\b(?:contains|starts-with)\(\s*(?:\.|text\(\))\s*,\s*|\btext\(\)\s*=\s*)(?:"([^"]+)"|'([^']+)')/g;
const ROLE = /@?\brole\s*=\s*["']([a-z]+)["']/g;

function elementName(input: Readonly<Record<string, unknown>>): string {
  if (typeof input.target === "string" && input.target.trim()) return quote(input.target.trim());
  const selector = typeof input.selector === "string" ? input.selector.trim() : "";
  const text = /^text=(.+)$/s
    .exec(selector)?.[1]
    ?.replace(/^(["'])(.*)\1$/s, "$2")
    .trim();
  if (text) return quote(text);
  // The last one is the element itself: the ones before it are its containers.
  const named = [...selector.matchAll(ELEMENT_NAME)].at(-1);
  const name = (named?.[1] ?? named?.[2])?.trim();
  if (name) return quote(name);
  const role = [...selector.matchAll(ROLE)].at(-1)?.[1];
  if (role && selector.endsWith("]")) return `${/^[aeiou]/.test(role) ? "an" : "a"} ${role}`;
  return input.action === "fill" ? "a field" : "an element";
}

/** Only the host: paths and queries can hold sign-in tokens. */
function siteName(url: unknown): string {
  try {
    return new URL(String(url)).host || "a page";
  } catch {
    return "a page";
  }
}

function keyName(key: unknown): string {
  // A single character is typed text, one key at a time.
  return typeof key === "string" &&
    /^(?:(?:Control|Alt|Meta|Command|Shift)\+)*[A-Z][A-Za-z]+\d*$/.test(key)
    ? key
    : "a key";
}

function waitedFor(input: Readonly<Record<string, unknown>>): string {
  const { durationMs, loadState, selector, state } = input;
  if (typeof durationMs === "number") {
    return durationMs < 1_000 ? `${durationMs}ms` : `${Number((durationMs / 1_000).toFixed(1))}s`;
  }
  if (typeof loadState === "string") return "for the page to load";
  if (typeof selector !== "string") return "for the page";
  const gone = state === "hidden" || state === "detached" ? " to go away" : "";
  return `for ${elementName(input)}${gone}`;
}

function describe(input: Readonly<Record<string, unknown>>): readonly [Verb, string] | undefined {
  const action = String(input.action);
  if (Object.hasOwn(ELEMENT_ACTIONS, action)) return [ELEMENT_ACTIONS[action]!, elementName(input)];
  switch (action) {
    case "open":
      return [OPEN, siteName(input.url)];
    case "tab_new":
      if (input.url !== undefined) return [OPEN, `${siteName(input.url)} in a new tab`];
      break;
    case "press":
      return [["press", "Pressing", "Pressed"], keyName(input.key)];
    case "wait":
      return [WAIT, waitedFor(input)];
    case "batch": {
      const count = Array.isArray(input.steps) ? input.steps.length : 0;
      return count > 0 ? [RUN, `${count} step${count === 1 ? "" : "s"}`] : undefined;
    }
  }
  return Object.hasOwn(PLAIN_ACTIONS, action) ? PLAIN_ACTIONS[action] : undefined;
}

/**
 * What a `browse` call did, from its input. Typed values, scripts and full addresses stay out of the
 * label, because they can hold secrets.
 */
export function browseCallLabel(item: OrchestrationV2TurnItem | undefined): string | undefined {
  if (item === undefined || !isPiTool(item, "browse") || !isRecord(item.input)) return undefined;
  const step = describe(item.input);
  if (step === undefined) return undefined;
  const [[base, doing, done], object] = step;
  switch (item.status) {
    case "completed":
      return `${done} ${object}`;
    case "pending":
    case "running":
      return `${doing} ${object}`;
    case "failed":
      return `Failed to ${base} ${object}`;
    default:
      return `${base[0]!.toUpperCase()}${base.slice(1)} ${object}`;
  }
}
