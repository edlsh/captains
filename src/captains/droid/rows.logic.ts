import type { CommandOutputView } from "@t3tools/client-runtime/state/command-output";
import type { ServerProvider } from "@t3tools/contracts/server";
import { parseGrepOutput } from "@t3tools/shared/grepOutput";
import { viewedImagePreviewPath } from "@t3tools/shared/mediaPreview";
import { appendTerminalOutput, EMPTY_TERMINAL_OUTPUT } from "@t3tools/shared/terminalOutput";

import {
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
  PlanId,
} from "../contracts";

// Not Pi's copy: Pi's script view asks this file which scripts are Droid's.
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Item = OrchestrationV2TurnItem;
type ItemOf<Type extends Item["type"]> = Extract<Item, { readonly type: Type }>;
type Tool = ItemOf<"dynamic_tool">;
type Input = Record<string, unknown>;
type SearchResult = NonNullable<ItemOf<"file_search">["results"]>[number];
type FileChange = NonNullable<ItemOf<"file_change">["changes"]>[number];

const DRIVER = "acpRegistry";

/**
 * T3 passes on no agent name for a local command, and the user can call the provider anything, so
 * the bridge is known by the options only it offers.
 */
export function isWorkstreamsProvider(
  provider: Pick<ServerProvider, "driver" | "models"> | undefined,
): boolean {
  if (provider?.driver !== DRIVER) return false;
  return provider.models.some((model) => {
    const ids = new Set(model.capabilities?.optionDescriptors?.map((option) => option.id));
    return ids.has("agent_model") && ids.has("autonomy");
  });
}

// Reading what Droid sent

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

/** Whether the input holds nothing but these keys, so another tool's call is left alone. */
const only = (input: Input, ...keys: ReadonlyArray<string>) =>
  Object.keys(input).every((key) => keys.includes(key));

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function outputText(output: unknown): string {
  if (typeof output === "string") return output;
  if (Array.isArray(output)) return output.map(outputText).filter(Boolean).join("\n");
  if (!isRecord(output)) return "";
  if (typeof output.text === "string") return output.text;
  return outputText(output.content);
}

const CUT = "[Earlier output truncated]\n\n";

/** The items of a JSON list, of which T3 may have kept only the end. */
function jsonList(value: string): { readonly items: ReadonlyArray<unknown>; cut: boolean } | null {
  if (!value.startsWith(CUT)) {
    const items = parseJson(value);
    return Array.isArray(items) ? { items, cut: false } : null;
  }
  const rest = value.slice(CUT.length);
  // The separator can also stand inside a matched line, so a few places are tried.
  for (const [separator, open] of [
    ["},{", "[{"],
    ['","', '["'],
  ] as const) {
    let at = rest.indexOf(separator);
    for (let tries = 0; at !== -1 && tries < 20; tries += 1) {
      const items = parseJson(open + rest.slice(at + separator.length));
      if (Array.isArray(items)) return { items, cut: true };
      at = rest.indexOf(separator, at + 1);
    }
  }
  return null;
}

// Items T3 has its own row for

const settled = (item: Item) =>
  item.status !== "pending" && item.status !== "running" && item.status !== "waiting";

function baseOf(item: Tool) {
  const {
    type: _type,
    toolName: _toolName,
    input: _input,
    output: _output,
    outputOmitted: _outputOmitted,
    outputExpired: _outputExpired,
    viewedImagePath: _viewedImagePath,
    viewedImageDimensions: _viewedImageDimensions,
    ...base
  } = item;
  return { ...base, title: null };
}

const named = (item: Tool, toolName: string, input: Input = {}): Tool => ({
  ...item,
  title: null,
  toolName,
  input,
});

const EXIT_LINE = /\n*\[Process exited with code (-?\d+)\]\s*$/;
const FAILED_LINE = /^Error: Command failed \(exit code: (-?\d+)\)\n/;

function command(item: Tool, input: Input): Item {
  const description = text(input.description) ?? text(input.summary);
  const native = {
    ...baseOf(item),
    type: "command_execution" as const,
    input: String(input.command),
    ...(description === undefined ? {} : { description }),
  };
  if (item.outputOmitted || item.output == null) {
    return item.outputOmitted ? { ...native, outputOmitted: true } : native;
  }
  const raw = outputText(item.output);
  const reported = isRecord(item.output) ? item.output.exitCode : undefined;
  const exitCode =
    typeof reported === "number"
      ? reported
      : Number(EXIT_LINE.exec(raw)?.[1] ?? FAILED_LINE.exec(raw)?.[1] ?? NaN);
  return {
    ...native,
    output: raw.replace(EXIT_LINE, "").replace(FAILED_LINE, ""),
    ...(Number.isInteger(exitCode) ? { exitCode } : {}),
  };
}

/** Droid's own result of an edit, which holds the diff. */
function receiptDiff(output: string): string | undefined {
  const receipt = output.startsWith("{") ? parseJson(output) : undefined;
  return isRecord(receipt) ? text(receipt.unifiedDiff) : undefined;
}

function reportedChanges(output: unknown): FileChange[] {
  const meta = isRecord(output) && isRecord(output._meta) ? output._meta.droid : undefined;
  const changes = isRecord(meta) && Array.isArray(meta.changes) ? meta.changes : [];
  return changes.flatMap((change: unknown): FileChange[] => {
    if (!isRecord(change)) return [];
    const [operation, path, oldPath] = [change.operation, change.path, change.oldPath].map(text);
    return operation && path ? [{ operation, path, ...(oldPath ? { oldPath } : {}) }] : [];
  });
}

const fileName = (path: string) => path.split("/").at(-1) || path;

function edit(item: Tool, path: string, input: Input): Item {
  // T3's edit row has no place for an error, and its normal row does.
  if (item.status === "failed") {
    const title = `Couldn’t edit ${fileName(path)}`;
    return { ...named(item, title, { file_path: path }), title };
  }
  const asked = text(input.operation) ?? ("content" in input ? "add" : "modify");
  const base = { ...baseOf(item), type: "file_change" as const, fileName: path };
  if (item.outputOmitted || item.output == null) {
    // The operation is the first file's, and the others have none until the row is opened.
    const files = Array.isArray(input.files) ? input.files.flatMap((file) => text(file) ?? []) : [];
    return {
      ...base,
      changes:
        files.length > 1
          ? files.map((file) => ({ operation: "changed", path: file }))
          : [{ operation: asked, path }],
    };
  }
  const reported = reportedChanges(item.output);
  if (reported.length > 0) {
    return { ...base, changes: reported, diffStr: outputText(item.output) };
  }
  const diff = receiptDiff(outputText(item.output));
  if (diff !== undefined) {
    return { ...base, changes: [{ operation: "modify", path }], diffStr: diff };
  }
  const changes = [{ operation: asked, path }];
  if (typeof input.content === "string") return { ...base, changes, diffStr: input.content };
  return typeof input.old_str === "string" && typeof input.new_str === "string"
    ? { ...base, changes, oldStr: input.old_str, newStr: input.new_str }
    : { ...base, changes };
}

/** A main thread's edit from before the bridge sent diffs: T3 kept Droid's result as the diff. */
function editWithReceipt(item: ItemOf<"file_change">): Item {
  const diffStr = item.diffStr === undefined ? undefined : receiptDiff(item.diffStr);
  return diffStr === undefined
    ? item
    : { ...item, diffStr, changes: [{ operation: "modify", path: item.fileName }] };
}

const NUMBERED_LINE = /^ *(\d+)→(.*)$/s;
const SHOWN_LINES =
  /\s*(?:<system-reminder>)?\[Showing lines (\d+)-\d+ of (\d+) total lines\](?:<\/system-reminder>)?\s*$/;
const NOT_KEPT = /^Read .+?: (lines? .+?); the file holds the bytes\.?$/s;

/** T3 takes the text of a read for the file's own lines, unless a file without lines is beside it. */
const readNote = (path: string, note: string) => ({
  type: "text",
  text: note,
  file: { filePath: path, content: "", startLine: 0 },
});

function read(item: Tool, path: string, input: Input): Item {
  const image = viewedImagePreviewPath(path);
  const { offset, limit } = input;
  const native: Tool = {
    ...named(item, "Read", {
      file_path: path,
      ...(offset === undefined ? {} : { offset }),
      ...(limit === undefined ? {} : { limit }),
    }),
    ...(image === undefined ? {} : { viewedImagePath: image }),
  };
  if (item.outputOmitted || item.status !== "completed" || image !== undefined) return native;
  if (isRecord(item.output) && isRecord(item.output.file)) return native;
  if (item.output == null) {
    const note = "No text to show. Droid doesn’t keep what a script reads.";
    return { ...native, output: readNote(path, note) };
  }
  const raw = outputText(item.output);
  if (raw === "") return native;
  const kept = NOT_KEPT.exec(raw.trim());
  if (kept) {
    const note = `Read ${kept[1]}. Droid doesn’t keep what a script reads.`;
    return { ...native, output: readNote(path, note) };
  }
  const shown = SHOWN_LINES.exec(raw);
  const body = shown ? raw.slice(0, shown.index) : raw;
  const lines = body.replace(CUT, "").replace(/\n$/, "").split("\n");
  // A cut can fall inside the first line.
  if (body.startsWith(CUT) && !NUMBERED_LINE.test(lines[0] ?? "")) lines.shift();
  const matches = lines.map((line) => NUMBERED_LINE.exec(line));
  const numbered = matches.length > 0 && matches.every((match) => match !== null);
  const first = numbered
    ? Number(matches[0]?.[1])
    : Number(shown?.[1] ?? (typeof offset === "number" && offset > 0 ? offset : 1));
  // The outline of a long file jumps from line to line, and T3 would count on from the first.
  const jumps = numbered && matches.some((match, index) => Number(match?.[1]) !== first + index);
  if (jumps || (!numbered && body.startsWith(CUT))) {
    return { ...native, output: readNote(path, raw) };
  }
  const content = numbered ? matches.map((match) => match?.[2] ?? "") : lines;
  return {
    ...native,
    output: {
      type: "text",
      file: {
        filePath: path,
        content: content.join("\n"),
        startLine: first,
        numLines: content.length,
        ...(shown ? { totalLines: Number(shown[2]) } : {}),
      },
    },
  };
}

const CUT_RESULTS = "Earlier results not shown";
const LEFT_OUT = /^\(\d+ bytes left out\)$/;

function grepResults(raw: string, root: string): ReadonlyArray<SearchResult> {
  const list = jsonList(raw);
  if (list === null) {
    const body = raw.replace(CUT, "");
    const lines = body.split("\n").filter((line) => line.trim() !== "");
    if (/^No (?:files|matches)/i.test(body)) return [];
    if (lines.every((line) => /^(?:\/|\.\/)[^:]*$/.test(line) || LEFT_OUT.test(line))) {
      return lines.map((line) =>
        LEFT_OUT.test(line) ? { fileName: root, preview: line } : { fileName: line },
      );
    }
    return parseGrepOutput(body, root) ?? [{ fileName: root, preview: body }];
  }
  const results = list.items.flatMap((found): SearchResult[] => {
    if (typeof found === "string") return found ? [{ fileName: found }] : [];
    if (!isRecord(found) || found.kind === "context" || !text(found.path)) return [];
    const line = Number(found.line);
    return [
      {
        fileName: String(found.path),
        ...(line > 0 ? { line } : {}),
        ...(typeof found.text === "string" ? { preview: found.text } : {}),
      },
    ];
  });
  return list.cut ? [{ fileName: root, preview: CUT_RESULTS }, ...results] : results;
}

function listing(raw: string, root: string): ReadonlyArray<SearchResult> {
  const names = jsonList(raw)?.items.flatMap((entry) =>
    isRecord(entry) && text(entry.name)
      ? [`${String(entry.name)}${/^dir/.test(String(entry.type)) ? "/" : ""}`]
      : [],
  );
  const preview = (names ? names.join("\n") : raw).trim();
  return preview ? [{ fileName: root, preview }] : [];
}

/** T3's search row cannot load its results, so a closed row stays a tool call T3 knows by name. */
function search(
  item: Tool,
  toolName: "Grep" | "Glob" | "LS",
  { pattern, glob, path }: { readonly [key in "pattern" | "glob" | "path"]?: string | undefined },
): Item {
  const native = named(item, toolName, {
    ...(pattern === undefined ? {} : { pattern }),
    ...(glob === undefined ? {} : { glob }),
    ...(path === undefined ? {} : { path }),
  });
  if (item.outputOmitted || item.output == null || !settled(item)) return native;
  const root = path ?? ".";
  const raw = outputText(item.output);
  const results =
    item.status === "failed"
      ? [{ fileName: root, preview: raw }]
      : toolName === "LS"
        ? listing(raw, root)
        : grepResults(raw, root);
  if (results.length === 0) return { ...native, output: "No matches." };
  return {
    ...baseOf(item),
    type: "file_search",
    ...((pattern ?? glob) === undefined ? {} : { pattern: pattern ?? glob }),
    results: [...results],
  };
}

const MAX_SNIPPET = 400;

function webResults(raw: string): NonNullable<ItemOf<"web_search">["results"]> {
  const results = raw.split(/\n-{3,}\n/).flatMap((block) => {
    // An address that Droid shortened has no scheme, and T3 then shows the title without a link.
    const url = /^\s*URL: *(\S+)/m.exec(block)?.[1];
    if (url === undefined) return [];
    const title = /\*\*(.+?)\*\*/.exec(block)?.[1];
    const snippet = block
      .slice(block.indexOf(url) + url.length)
      .replace(/^\s*Published:.*$/m, "")
      .replace(/\s+/g, " ")
      .trim();
    return [
      {
        url,
        ...(title ? { title } : {}),
        ...(snippet
          ? {
              snippet: snippet.length > MAX_SNIPPET ? `${snippet.slice(0, MAX_SNIPPET)}…` : snippet,
            }
          : {}),
      },
    ];
  });
  if (results.length > 0) return results;
  const urls = raw.match(/https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:]/g) ?? [];
  return [...new Set(urls)].map((url) => ({ url }));
}

function web(item: Tool, input: Input): Item {
  const raw = item.outputOmitted ? "" : outputText(item.output);
  const base = { ...baseOf(item), type: "web_search" as const };
  const url = text(input.url);
  if (url !== undefined) {
    return { ...base, patterns: [url], results: [{ url, ...(raw ? { snippet: raw } : {}) }] };
  }
  const query = String(input.query);
  const results = item.status === "failed" && raw ? [{ title: raw }] : webResults(raw);
  return {
    ...base,
    title: `Web search: ${query}`,
    patterns: [query],
    ...(results.length > 0 ? { results } : {}),
  };
}

const TODO_STATUS = { completed: "completed", in_progress: "running", pending: "pending" } as const;

function todoList(item: Tool, todos: string): Item {
  const steps = todos.split("\n").flatMap((line, index) => {
    const step = /^\s*(?:\d+\.|[-*])\s*\[(completed|in_progress|pending)\]\s*(\S.*)$/.exec(line);
    if (!step) return [];
    const status = TODO_STATUS[step[1] as keyof typeof TODO_STATUS];
    return [{ id: String(index), text: step[2]!.trim(), status }];
  });
  if (steps.length === 0 || item.status === "failed") return item;
  return {
    ...baseOf(item),
    type: "todo_list",
    planId: PlanId.make(`droid-todo:${item.id}`),
    steps,
  };
}

/** Pi's view draws scripts by this name, with their code, calls and output. */
const SCRIPT_TOOL = "codemode";

function script(item: Tool, code: string, title?: string): Item {
  const shown = title ?? /^\s*\/\/ *(?:@script: *)?(?!@)(\S.*)$/m.exec(code)?.[1];
  return named(item, SCRIPT_TOOL, { ...(shown === undefined ? {} : { title: shown }), code });
}

const TASK_CHANGES: Readonly<Record<string, string>> = {
  todo: "Reopened",
  in_progress: "Started",
  in_review: "Sent for review:",
  done: "Finished",
  canceled: "Canceled",
};

/** What a workstream tool did, for rows that came with only the tool's name. */
function workstreamLabel(toolName: string, input: Input): string | undefined {
  const title = text(input.title);
  const task = text(input.taskId);
  switch (toolName) {
    case "CreateTask":
      return title && `Added task: ${title}`;
    case "UpdateTask": {
      const change = TASK_CHANGES[String(input.status)] ?? "Updated";
      return task && `${change} ${task}${title ? `: ${title}` : ""}`;
    }
    case "ReadTask":
      return task && `Read ${task}`;
    case "ListTasks":
      return "Listed tasks";
    case "SpawnAgent":
      return title && `Started agent: ${title}`;
    case "RenameAgent":
      return title && `Renamed agent to ${title}`;
    case "ArchiveAgent":
      return "Archived an agent";
    case "InterruptAgent":
      return "Stopped an agent";
    case "ListAgents":
      return "Listed agents";
    case "RequestAttention":
      return text(input.note) && `Asked for a review: ${text(input.note)}`;
    case "WaitFor":
      return input.action === "kill"
        ? "Stopped a background job"
        : input.action === "status"
          ? "Checked a background job"
          : "Waited for a background job";
    default:
      return undefined;
  }
}

// `mcp__server__tool` and `server.tool` keep the integration row T3 gives them.
const MCP_NAME = /^mcp__|^[\w-]+\.[\w-]+$/;
const CREATE_START = /^\{"file_path":"((?:[^"\\]|\\.)+)","content":/;
// The cut can fall inside an escaped character, which is then left out.
const COMMAND_START = /^\{"command":"((?:[^"\\]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))+)/;
const SCRIPT_START = /^\{(?:"title":"((?:[^"\\]|\\.)+)",)?"(?:code|script)":/;

/**
 * Above 16 KiB the web client gets only the start of the input, which can still say what the call
 * is. An opened row loads the rest.
 */
function convertCut(item: Tool, toolName: string, input: Input): Item {
  const summary = String(input.summary);
  const found = (start: RegExp) => {
    const string = start.exec(summary)?.[1];
    return string === undefined ? undefined : text(parseJson(`"${string}"`));
  };
  const path = found(CREATE_START);
  if (path !== undefined) return edit(item, path, { content: "" });
  if (SCRIPT_START.test(summary)) {
    const title = found(SCRIPT_START) ?? (toolName === "js" ? undefined : toolName);
    return named(item, SCRIPT_TOOL, { ...input, ...(title === undefined ? {} : { title }) });
  }
  const start = found(COMMAND_START);
  if (start === undefined) return item;
  const description = toolName === "Ran command" ? undefined : toolName;
  const ran = command(item, { command: start, description });
  return ran.type === "command_execution" ? { ...ran, outputOmitted: true } : ran;
}

function convertTool(item: Tool, toolName: string): Item {
  if (isRecord(item.input) && item.input.truncated === true) {
    return convertCut(item, toolName, item.input);
  }
  const input = isRecord(item.input) ? item.input : {};
  const path = text(input.file_path);

  if (
    text(input.command) &&
    only(input, "command", "description", "summary", "riskLevel", "timeout", "fireAndForget")
  ) {
    return command(item, input);
  }
  if (path !== undefined) {
    if (["old_str", "edits", "content", "operation"].some((key) => key in input)) {
      return edit(item, path, input);
    }
    return /^Read\b/.test(toolName) ? read(item, path, input) : item;
  }
  if (text(input.todos)) return todoList(item, String(input.todos));
  if (/^(?:Grep|Searched)\b/.test(toolName) && text(input.pattern)) {
    return search(item, "Grep", {
      pattern: text(input.pattern),
      glob: text(input.glob_pattern) ?? text(input.glob),
      path: text(input.path),
    });
  }
  if ("patterns" in input || (toolName === "Glob" && text(input.glob))) {
    const { patterns } = input;
    return search(item, "Glob", {
      glob: text(input.glob) ?? (Array.isArray(patterns) ? patterns.join(", ") : text(patterns)),
      path: text(input.path) ?? text(input.folder),
    });
  }
  if ("directory_path" in input || toolName === "LS") {
    return search(item, "LS", { path: text(input.directory_path) ?? text(input.path) });
  }
  if (text(input.url) && only(input, "url")) return web(item, input);
  if (/^(?:Web ?search|Searched)\b/i.test(toolName) && text(input.query)) return web(item, input);
  if (/^Skill\b/.test(toolName) && text(input.skill)) return named(item, "Skill", input);
  if (text(input.script)) return script(item, String(input.script));
  if (toolName === "js" && text(input.code)) {
    return script(item, String(input.code), text(input.title));
  }
  if (text(input.message) && toolName.startsWith("Message to ")) {
    const { sessionId: _sessionId, ...shown } = input;
    if (item.status !== "completed") return { ...item, input: shown };
    // The result only says that the message was queued.
    const { output: _output, outputOmitted: _omitted, ...sent } = item;
    return { ...sent, input: shown };
  }
  const label = workstreamLabel(toolName, input);
  return label === undefined ? item : { ...named(item, label, input), title: label };
}

const converted = new WeakMap<Item, Item>();
const droidItems = new WeakSet<Item>();

/**
 * A worker's tool call as the item T3 keeps for Claude and Codex, so T3's own views draw it. The
 * server stores every worker call as a generic tool. What is not recognised comes back unchanged.
 */
export function nativeItem(item: Item): Item {
  let native = converted.get(item);
  if (native === undefined) {
    native = item;
    if (String(item.nativeItemRef?.driver) === DRIVER) {
      if (item.type === "file_change") native = editWithReceipt(item);
      else if (
        item.type === "dynamic_tool" &&
        item.toolSource === undefined &&
        item.toolName !== null &&
        !MCP_NAME.test(item.toolName)
      ) {
        native = convertTool(item, item.toolName);
      }
    }
    converted.set(item, native);
    if (native !== item) droidItems.add(native);
  }
  return native;
}

/** Whether `nativeItem` made this item. */
export const isDroidItem = (item: Item) => droidItems.has(item);

/** Whether an opened row must load the item. Undefined leaves the answer to T3. */
export function droidItemFetches(item: Item): boolean | undefined {
  if (!droidItems.has(item)) return undefined;
  if (item.type === "command_execution") return item.outputOmitted === true;
  // A closed row knows only the names of a patch's files, not what happened to each.
  if (item.type === "file_change") {
    return settled(item) && item.diffStr === undefined && (item.changes?.length ?? 0) > 1;
  }
  return item.type === "web_search" ? settled(item) : undefined;
}

/** T3 labels a web search with its query alone, and then finds nothing more to open. */
export function droidRowLabel(item: Item | undefined): string | undefined {
  return item?.type === "web_search" && droidItems.has(item)
    ? (item.title ?? undefined)
    : undefined;
}

// Rows

type Row = OrchestrationV2ProjectedTurnItem;

/** Droid's id of the call, which T3 keeps at the end of its own. */
const callId = (item: Item) => item.nativeItemRef?.nativeId?.split(":tool:").at(-1) ?? null;

export const isDroidScript = (item: Item) =>
  item.type === "dynamic_tool" && item.toolName === SCRIPT_TOOL && droidItems.has(item);

const convertedRows = new WeakMap<Row, Row>();
const nestedRows = new WeakMap<Row, Row>();
const convertedLists = new WeakMap<ReadonlyArray<Row>, ReadonlyArray<Row>>();

function nativeRow(row: Row): Row {
  let native = convertedRows.get(row);
  if (native === undefined) {
    const item = nativeItem(row.item);
    native = item === row.item ? row : { ...row, item };
    convertedRows.set(row, native);
  }
  return native;
}

/** A thread's rows as T3's own items. A row that did not change stays the same object. */
export function nativeRows(rows: ReadonlyArray<Row>): ReadonlyArray<Row> {
  const known = convertedLists.get(rows);
  if (known) return known;
  let native: ReadonlyArray<Row> = rows.map(nativeRow);
  const scripts = new Map(
    native.flatMap(({ item }) => {
      const id = isDroidScript(item) ? callId(item) : null;
      return id === null ? [] : [[id, item.id] as const];
    }),
  );
  if (scripts.size > 0) {
    native = native.map((row) => {
      // Droid numbers a script's calls after the script: `call_a_0_1` is a call of `call_a_0`.
      const parent = scripts.get(callId(row.item)?.replace(/_\d+$/, "") ?? "");
      if (parent === undefined || parent === row.item.id) return row;
      let nested = nestedRows.get(row);
      if (nested === undefined) {
        const item = { ...row.item, parentItemId: parent };
        if (droidItems.has(row.item)) droidItems.add(item);
        nested = { ...row, item };
        nestedRows.set(row, nested);
      }
      return nested;
    });
  }
  convertedLists.set(rows, native);
  return native;
}

/** What T3's command panel shows for a worker's command, whose output the server does not stream. */
export function commandOutputView(item: Item | null, running: boolean): CommandOutputView {
  const native = item === null ? null : nativeItem(item);
  if (native?.type !== "command_execution") {
    return {
      output: appendTerminalOutput(EMPTY_TERMINAL_OUTPUT, "Output is no longer available."),
      running: false,
    };
  }
  const raw = native.output ?? "";
  const cut = raw.startsWith(CUT);
  return {
    output: appendTerminalOutput(
      { ...EMPTY_TERMINAL_OUTPUT, truncated: cut },
      cut ? raw.slice(CUT.length) : raw,
    ),
    running,
  };
}
