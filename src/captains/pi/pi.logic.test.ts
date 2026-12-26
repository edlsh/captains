import { describe, expect, it } from "vite-plus/test";

import type { WorkLogEntry } from "../../../session-logic";
import {
  countToolNames,
  latestTodoCall,
  nestScriptCalls,
  runIsLive,
  scriptOutput,
  scriptTitle,
  selectPiTodo,
  todoCallLabel,
  todoTaskList,
} from "./pi.logic";

const pi = { nativeItemRef: { driver: "pi" } };
const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "dynamic_tool",
  toolName: "codemode",
  status: "completed",
  parentItemId: null,
  threadId: "t",
  runId: "r",
  nodeId: "n",
  ...pi,
  ...extra,
});
const entry = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, projectedItem: { item: item(id, extra) } }) as unknown as WorkLogEntry;
const ids = (entries: ReadonlyArray<WorkLogEntry> | undefined) => entries?.map(({ id }) => id);

describe("nestScriptCalls", () => {
  it("moves a script's calls under it and keeps requests where the user can answer them", () => {
    const { listed, calls } = nestScriptCalls([
      entry("script"),
      entry("bash", { type: "command_execution", parentItemId: "script" }),
      entry("approval", { type: "approval_request", parentItemId: "script" }),
      entry("direct", { toolName: "read" }),
      entry("orphan", { toolName: "read", parentItemId: "script-in-another-group" }),
    ]);
    expect(ids(listed)).toEqual(["script", "approval", "direct", "orphan"]);
    expect(ids(calls.get("script"))).toEqual(["bash"]);
  });

  it("leaves other agents' tools alone", () => {
    const entries = [
      entry("parent", { nativeItemRef: { driver: "codex" } }),
      entry("child", { toolName: "read", parentItemId: "parent" }),
    ];
    expect(nestScriptCalls(entries).listed).toEqual(entries);
  });
});

describe("script labels", () => {
  it("uses a leading comment, not the options line", () => {
    expect(scriptTitle({ code: '// @options: {"timeout_ms": 5}\n// Compare lockfiles\nx()' })).toBe(
      "Compare lockfiles",
    );
    expect(scriptTitle({ code: "x() // later" })).toBeNull();
    expect(scriptTitle({ summary: "cut by T3", truncated: true })).toBeNull();
  });

  it("counts calls by tool, without MCP server names", () => {
    expect(countToolNames(["read", "bash", "mcp__t3-code__task_status", "bash"])).toBe(
      "bash ×2, read, task_status",
    );
  });
});

describe("scriptOutput", () => {
  const header = "Script completed\nWall time 0.5 seconds\nOutput:\n";

  it("splits one part per text() call and formats JSON", () => {
    expect(scriptOutput(`${header}==> text 1/2 <==\n{"a":1}\n==> text 2/2 <==\nplain`)).toEqual([
      { text: '{\n  "a": 1\n}', json: true },
      { text: "plain", json: false },
    ]);
  });

  it("keeps script JSON intact under a mobile activity summary without hiding lookalike output", () => {
    const summary = "Pi activity · 1 call · all passed\n✓ read  file.ts  12ms\n\n";
    const output = '==> text 1/2 <==\n{"ok":true}\n==> text 2/2 <==\noriginal';
    for (const separator of ["", "\n"]) {
      const text = [summary.trimEnd() + "\n", header, output].join(separator);
      expect(scriptOutput(text)).toEqual([
        { text: '{\n  "ok": true\n}', json: true },
        { text: "original", json: false },
      ]);
    }
    expect(scriptOutput(header + summary + "keep this")).toEqual([
      { text: summary + "keep this", json: false },
    ]);
  });

  it("keeps text it cannot split or reformat without loss", () => {
    const big = '{"id":12345678901234567890}';
    expect(scriptOutput(header + big)).toEqual([{ text: big, json: false }]);
    expect(scriptOutput("Validation failed")).toEqual([{ text: "Validation failed", json: false }]);
  });
});

describe("todo list", () => {
  const output = (tasks: unknown, v = 1) => ({
    content: [],
    structuredContent: { piT3: { v, kind: "todo", tasks } },
  });
  const tasks = [
    { id: 1, subject: "Read", status: "completed" },
    { id: 2, subject: "Build", status: "in_progress", activeForm: "Building" },
  ];
  const list = (value: unknown, live = true) =>
    todoTaskList(item("todo", { toolName: "todo", output: value }) as never, live);

  it("shows what is running only while the run is live", () => {
    expect(list(output(tasks))?.steps.map((step) => [step.text, step.status])).toEqual([
      ["Read", "completed"],
      ["Building", "running"],
    ]);
    expect(list(output(tasks), false)?.steps[1]).toMatchObject({
      text: "Build",
      status: "pending",
    });
  });

  it("shows nothing for a cleared list, an unknown version or plain text", () => {
    expect(list(output([]))).toBeNull();
    expect(list(output(tasks, 2))).toBeNull();
    expect(list("Updated #2")).toBeNull();
  });

  it("says what a call changed, and leaves reads to T3's label", () => {
    const label = (input: unknown) =>
      todoCallLabel(item("todo", { toolName: "todo", input }) as never);
    expect(label({ action: "create", tasks: [{ subject: "A" }, { subject: "B" }] })).toBe(
      "Added 2 tasks",
    );
    expect(label({ action: "update", id: 2, status: "completed" })).toBe("Finished task 2");
    expect(label({ action: "update", id: 2, addBlockedBy: [1] })).toBe("Updated task 2");
    expect(label({ action: "list" })).toBeUndefined();
  });

  it("reads the newest finished call", () => {
    const rows = [
      item("old", { toolName: "todo" }),
      item("new", { toolName: "todo" }),
      item("running", { toolName: "todo", status: "running" }),
    ].map((value) => ({ item: value }));
    expect(latestTodoCall({ visibleTurnItems: rows } as never)?.item.id).toBe("new");
  });

  it("keeps the todo call and the live run when T3 hands out selected parts", () => {
    const rows = [item("old", { toolName: "todo" }), item("new", { toolName: "todo" }), item("x")];
    const selected = selectPiTodo({
      runs: [{ status: "completed" }, { status: "running" }],
      visibleTurnItems: rows.map((value) => ({ item: value })),
    } as never);
    expect(latestTodoCall(selected)?.item.id).toBe("new");
    expect(runIsLive(selected)).toBe(true);
    expect(selectPiTodo({ runs: [], visibleTurnItems: [] } as never)).toBeNull();
  });
});
