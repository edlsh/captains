import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import {
  NodeId,
  type OrchestrationV2TurnItem,
  type OrchestrationV2ProjectedTurnItem,
  PlanId,
} from "../contracts";

import type { TaskListPlan, WorkLogEntry } from "../../../session-logic";
import { isDroidScript } from "../droid/rows.logic";

type ToolItem = Extract<OrchestrationV2TurnItem, { readonly type: "dynamic_tool" }>;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isPiTool = (item: { readonly type: string }, toolName: string): item is ToolItem =>
  item.type === "dynamic_tool" &&
  (item as ToolItem).toolName === toolName &&
  String((item as ToolItem).nativeItemRef?.driver) === "pi";

/** What the pi-t3 extension attached to a tool result; other versions are ignored. */
function piPayload(output: unknown, kind: string): Record<string, unknown> | null {
  const structured = isRecord(output) ? output.structuredContent : undefined;
  const payload = isRecord(structured) ? structured.piT3 : undefined;
  return isRecord(payload) && payload.v === 1 && payload.kind === kind ? payload : null;
}

// Scripts

/** Droid Workstreams' scripts are given Pi's name for one, so both are drawn here. */
export function scriptItem(entry: WorkLogEntry): OrchestrationV2ProjectedTurnItem | null {
  const projected = entry.projectedItem;
  return projected && (isPiTool(projected.item, "codemode") || isDroidScript(projected.item))
    ? projected
    : null;
}

// Requests stay in the list, where the user answers them.
const NESTED_TYPES: ReadonlySet<string> = new Set([
  "dynamic_tool",
  "command_execution",
  "file_change",
  "file_search",
  "web_search",
]);

/** Moves each script's tool calls out of the list and under the script. */
export function nestScriptCalls<Entry extends WorkLogEntry>(entries: ReadonlyArray<Entry>) {
  const calls = new Map<string, Entry[]>();
  for (const entry of entries) {
    const script = scriptItem(entry);
    if (script) calls.set(script.item.id, []);
  }
  const listed = entries.filter((entry) => {
    const item = entry.projectedItem?.item;
    const siblings =
      item?.parentItemId && NESTED_TYPES.has(item.type) ? calls.get(item.parentItemId) : undefined;
    siblings?.push(entry);
    return siblings === undefined;
  });
  return { listed, calls };
}

export function scriptCode(input: unknown): string | null {
  const code = isRecord(input) ? input.code : undefined;
  return typeof code === "string" && code.trim() ? code.trim() : null;
}

/** A script that opens with a comment says what it does. Droid Workstreams sends a title. */
export function scriptTitle(input: unknown): string | null {
  if (isRecord(input) && typeof input.title === "string" && input.title.trim()) {
    return input.title.trim();
  }
  for (const line of scriptCode(input)?.split("\n", 5) ?? []) {
    const comment = /^\s*\/\/\s*(.*?)\s*$/.exec(line)?.[1];
    if (comment === undefined) return null;
    if (comment && !comment.startsWith("@options")) return comment;
  }
  return null;
}

/** `bash ×3, read`, most used first. MCP tools show without their server. */
export function countToolNames(names: ReadonlyArray<string>): string {
  const counts = new Map<string, number>();
  for (const name of names) {
    const short = name.startsWith("mcp__") ? (name.split("__").at(-1) ?? name) : name;
    counts.set(short, (counts.get(short) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
    .join(", ");
}

export function callName(entry: WorkLogEntry): string {
  const item = entry.projectedItem?.item;
  switch (item?.type) {
    case "command_execution":
      return "bash";
    case "file_change":
      return "edit";
    case "file_search":
      return "search";
    case "web_search":
      return "web search";
    case "dynamic_tool":
      return item.toolName ?? "tool";
    default:
      return "tool";
  }
}

export interface ScriptOutputPart {
  readonly text: string;
  readonly json: boolean;
}

function outputPart(text: string): ScriptOutputPart {
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      const value: unknown = JSON.parse(trimmed);
      // Only text that survives a round trip is reformatted: parsing can round numbers.
      if (JSON.stringify(value) === trimmed) {
        return { text: JSON.stringify(value, null, 2), json: true };
      }
    } catch {
      // Not JSON.
    }
  }
  return { text: text.replace(/^\n+|\s+$/g, ""), json: false };
}

// The mobile summary precedes Pi's own header, never the script's actual output.
export const mobileActivity =
  /^Pi activity · \d+ calls? · [^\n]+\n(?:[^\n]+\n){1,13}\n?(?=Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:)/;

/** Splits Pi's `Script completed … Output:` text into one part per `text()` call. */
export function scriptOutput(raw: string): ReadonlyArray<ScriptOutputPart> {
  const text = raw.replace(mobileActivity, "");
  const header = /^Script (?:completed|failed)\nWall time [\d.]+ seconds\nOutput:\n?/.exec(text);
  let rest = header ? text.slice(header[0].length) : text;
  const parts: string[] = [];
  // T3 joins separate text blocks with an extra newline when an image or metadata is present.
  if (header && rest.startsWith("\n==> text 1/")) rest = rest.slice(1);
  const total = header ? /^==> text 1\/(\d+) <==\n/.exec(rest)?.[1] : undefined;
  if (total !== undefined) {
    rest = rest.slice(rest.indexOf("\n") + 1);
    for (let next = 2; next <= Number(total); next += 1) {
      const marker = `\n==> text ${next}/${total} <==\n`;
      const at = rest.indexOf(marker);
      if (at === -1) break;
      parts.push(rest.slice(0, at));
      rest = rest.slice(at + marker.length);
    }
  }
  parts.push(rest);
  return parts.map(outputPart).filter((part) => part.text !== "");
}

export interface ScriptModelCall {
  readonly key: string;
  readonly name: string;
  readonly status: string;
  readonly args: string | null;
  readonly durationMs: number | null;
  readonly cost: number | null;
  readonly error: string | null;
}

export function scriptExtras(output: unknown): {
  readonly modelCalls: ReadonlyArray<ScriptModelCall>;
  readonly omitted: number;
  readonly fullOutputPath: string | null;
} {
  const payload = piPayload(output, "codemode");
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const number = (value: unknown) => (typeof value === "number" ? value : null);
  const calls = Array.isArray(payload?.modelCalls) ? payload.modelCalls : [];
  return {
    modelCalls: calls.flatMap((call: unknown, index) =>
      isRecord(call) && typeof call.name === "string"
        ? [
            {
              key: `${index}:${call.name}`,
              name: call.name,
              status: text(call.status) ?? "ok",
              args: text(call.args),
              durationMs: number(call.durationMs),
              cost: number(call.cost),
              error: text(call.error),
            },
          ]
        : [],
    ),
    omitted: number(payload?.omitted) ?? 0,
    fullOutputPath: text(payload?.fullOutputPath),
  };
}

// Tasks

/** Pi reports its whole todo list with every call, so the newest result is the current list. */
export function latestTodoCall(projection: Pick<ThreadStructure, "visibleTurnItems"> | null) {
  const row = projection?.visibleTurnItems.findLast(
    ({ item }) => isPiTool(item, "todo") && item.status === "completed",
  );
  return row && isPiTool(row.item, "todo") ? { ...row, item: row.item } : null;
}

/** The parts of a thread its todo list is read from, for T3 versions that hand out selected parts. */
export function selectPiTodo(
  thread: ThreadStructure | null,
): Pick<ThreadStructure, "runs" | "visibleTurnItems"> | null {
  const call = latestTodoCall(thread);
  if (thread === null || call === null) return null;
  return {
    runs: thread.runs.filter((run) => LIVE_RUN_STATUSES.has(run.status)),
    visibleTurnItems: [call],
  };
}

const TODO_STATUS_LABELS: Readonly<Record<string, string>> = {
  pending: "Reopened",
  in_progress: "Started",
  completed: "Finished",
  deleted: "Removed",
};

/** What a `todo` call did, from its input: the output is only sent on request. */
export function todoCallLabel(item: OrchestrationV2TurnItem | undefined): string | undefined {
  if (item === undefined || !isPiTool(item, "todo") || !isRecord(item.input)) return undefined;
  const { action, id, status, subject, tasks } = item.input;
  const name = typeof subject === "string" && subject.trim() ? subject.trim() : null;
  if (action === "create") {
    if (Array.isArray(tasks)) return `Added ${tasks.length} task${tasks.length === 1 ? "" : "s"}`;
    return name ? `Added task: ${name}` : undefined;
  }
  if (action === "clear") return "Cleared the task list";
  if (typeof id !== "number") return undefined;
  if (action === "delete") return `Removed task ${id}`;
  if (action !== "update") return undefined;
  return `${TODO_STATUS_LABELS[String(status)] ?? "Updated"} task ${id}${name ? `: ${name}` : ""}`;
}

const LIVE_RUN_STATUSES: ReadonlySet<string> = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
]);

export function runIsLive(projection: Pick<ThreadStructure, "runs"> | null): boolean {
  return projection?.runs.some((run) => LIVE_RUN_STATUSES.has(run.status)) ?? false;
}

const STEP_STATUS: Readonly<Record<string, TaskListPlan["steps"][number]["status"]>> = {
  pending: "pending",
  in_progress: "running",
  completed: "completed",
};

export function todoTaskList(item: OrchestrationV2TurnItem, live: boolean): TaskListPlan | null {
  if (item.type !== "dynamic_tool") return null;
  const tasks = piPayload(item.output, "todo")?.tasks;
  if (!Array.isArray(tasks)) return null;
  const steps = tasks.flatMap((task: unknown): TaskListPlan["steps"][number][] => {
    if (!isRecord(task) || typeof task.subject !== "string" || !task.subject.trim()) return [];
    const reported = STEP_STATUS[String(task.status)];
    if (reported === undefined) return [];
    // As in T3's own lists, nothing is running once the run has ended.
    const status = reported === "running" && !live ? "pending" : reported;
    const active = typeof task.activeForm === "string" ? task.activeForm.trim() : "";
    return [
      {
        id: `${task.id}`,
        text: status === "running" && active ? active : task.subject.trim(),
        status,
      },
    ];
  });
  if (steps.length === 0) return null;
  return {
    id: PlanId.make(`pi-todo:${item.id}`),
    threadId: item.threadId,
    runId: item.runId,
    nodeId: item.nodeId ?? NodeId.make(`pi-todo:${item.id}`),
    status: "active",
    kind: "todo_list",
    steps,
  };
}
