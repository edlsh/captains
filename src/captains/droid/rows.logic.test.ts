import { workEntryIconName } from "@t3tools/client-runtime/work-log/entry-icon";
import {
  fileReadExcerpt,
  turnItemNeedsDetailFetch,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { toolCallDiff } from "../../../lib/toolCallDiff";
import { deriveTimelineEntriesFromVisibleTurnItems } from "../../../session-logic";
import { resolveExternalWebLinkHref } from "../../chat/externalLinkContextMenu";
import { workEntryDisplayLabel } from "../../chat/MessagesTimeline.logic";
import type { OrchestrationV2ProjectedTurnItem, OrchestrationV2TurnItem } from "../contracts";
import { isDroidScript } from "../droidItems";
import { nestScriptCalls, scriptTitle } from "../pi/pi.logic";
import {
  commandOutputView,
  droidItemFetches,
  isWorkstreamsProvider,
  nativeItem,
  nativeRows,
} from "./rows.logic";

const now = DateTime.makeUnsafe("2026-12-30T12:00:00Z");

/** A worker's tool call the way a stock server stores it. */
const tool = (toolName: string, input: unknown, extra: Record<string, unknown> = {}) =>
  ({
    id: "item",
    type: "dynamic_tool",
    threadId: "worker",
    runId: null,
    nodeId: "n",
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: { driver: "acpRegistry", nativeId: "d:tool:call_a_0", strength: "strong" },
    parentItemId: null,
    ordinal: 1,
    status: "completed",
    title: toolName,
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    toolName,
    input,
    ...extra,
  }) as unknown as OrchestrationV2TurnItem;

/** What the bridge sent before it followed the contract: text blocks and Droid's own input. */
const blocks = (text: string) => ({
  output: [{ type: "content", content: { type: "text", text } }],
});
const result = (text: string, extra: Record<string, unknown> = {}, droid = {}) => ({
  output: { type: "text", text, ...extra, _meta: { droid: { v: 1, ...droid } } },
});
const closed = { outputOmitted: true };

const rowOf = (item: OrchestrationV2TurnItem) =>
  ({
    item,
    visibility: "visible",
    sourceThreadId: item.threadId,
    sourceItemId: item.id,
  }) as unknown as OrchestrationV2ProjectedTurnItem;

const entryOf = (item: OrchestrationV2TurnItem) => {
  const [entry] = deriveTimelineEntriesFromVisibleTurnItems({
    visibleTurnItems: nativeRows([rowOf(item)]),
    optimisticMessages: [],
  });
  if (entry?.kind !== "work") throw new Error("not a work row");
  return entry.entry;
};
// T3 names a file from its workspace folder, here `w`.
const rowText = (item: OrchestrationV2TurnItem) =>
  `${workEntryIconName(entryOf(item))}: ${workEntryDisplayLabel(entryOf(item), "/w")}`;

describe("closed rows", () => {
  it.each([
    // The bridge's first version, whose titles T3 replaced with its own.
    [
      "Ran command",
      { command: "bun test", summary: "Run the tests", riskLevel: "low" },
      "terminal: Run the tests",
    ],
    [
      "Changed files",
      { file_path: "/w/src/a.ts", old_str: "a", new_str: "b" },
      "square-pen: Edited w/src/a.ts",
    ],
    ["Changed files", { file_path: "/w/src/a.ts", content: "a" }, "square-pen: Created w/src/a.ts"],
    ["Read /w/src/a.ts", { file_path: "/w/src/a.ts", offset: 5 }, "eye: Read w/src/a.ts"],
    [
      "Searched foo in src",
      { pattern: "foo", path: "/w/src", output_mode: "content" },
      "search: Searched foo in src",
    ],
    [
      "Searched files",
      { patterns: ["*.ts", "*.tsx"], folder: "/w/src" },
      "search: Searched files *.ts, *.tsx in src",
    ],
    ["Searched files", { directory_path: "/w/src" }, "search: Searched in src"],
    [
      "TodoWrite",
      { todos: "1. [completed] Read\n2. [in_progress] Write" },
      "list-todo: Tasks 1/2 · Write",
    ],
    ["Skill capture", { skill: "capture" }, "wrench: Skill: capture"],
    ["UpdateTask", { taskId: "TASK-7", status: "done" }, "wrench: Finished TASK-7"],
    // The contract's inputs.
    [
      "Run the tests",
      { command: "bun test", description: "Run the tests" },
      "terminal: Run the tests",
    ],
    [
      "Edited a.ts",
      { file_path: "/w/src/a.ts", operation: "modify" },
      "square-pen: Edited w/src/a.ts",
    ],
    [
      "Edited 3 files",
      { file_path: "/w/a.ts", operation: "add", files: ["/w/a.ts", "/w/b.ts", "/w/c.ts"] },
      "square-pen: w/a.ts +2 more",
    ],
    ["Glob", { glob: "*.ts", path: "/w/src" }, "search: Searched files *.ts in src"],
  ])("%s %j", (toolName, input, expected) => {
    expect(rowText(tool(toolName, input, closed))).toBe(expected);
  });

  it("names the file of an input too large for the wire", () => {
    const input = {
      truncated: true,
      summary: '{"file_path":"/w/src/big \\"a\\".ts","content":"import { …',
    };
    expect(rowText(tool("Changed files", input, closed))).toBe(
      'square-pen: Created w/src/big "a".ts',
    );
  });

  it("keeps a long command and a long script what they are until they are opened", () => {
    const cut = (toolName: string, input: unknown, length: number) =>
      tool(toolName, {
        truncated: true,
        summary: `${JSON.stringify(input).slice(0, length)}…`,
      });
    // The cut falls inside the second line break.
    const command = { command: 'cat <<EOF\n"x"\n'.repeat(2), description: "Write the file" };
    const ran = cut("Write the file", command, 29);
    expect(rowText(ran)).toBe("terminal: Write the file");
    expect(nativeItem(ran)).toMatchObject({ input: 'cat <<EOF\n"x"' });
    expect(droidItemFetches(nativeItem(ran))).toBe(true);

    const code = { title: 'Update "a"', code: '// Update "a"\nawait tools.Edit({})' };
    const script = nativeItem(cut("js", code, 50));
    expect(isDroidScript(script) && script.type === "dynamic_tool" && script.input).toMatchObject({
      title: 'Update "a"',
    });
    expect(turnItemNeedsDetailFetch(script)).toBe(true);
  });
});

describe("what stays T3's own row", () => {
  it.each([
    [
      "another provider's call",
      tool("Bash", { command: "ls" }, { nativeItemRef: { driver: "pi" } }),
    ],
    ["an MCP call", tool("linear.get_issue", { command: "x" })],
    [
      "a call of T3's own tools",
      tool(
        "t3-code.t3_thread_start",
        { title: "x" },
        { output: { content: [{ type: "text", text: "Started" }], _meta: { droid: { v: 1 } } } },
      ),
    ],
    [
      "a command with an input Droid does not have",
      tool("deploy", { command: "up", region: "eu" }),
    ],
    ["a tool nobody knows", tool("Frobnicate", { level: 3 })],
    ["a call without input", tool("Read", null)],
    ["a todo list in another format", tool("TodoWrite", { todos: "write the thing" })],
  ])("%s", (_name, item) => {
    expect(nativeItem(item)).toBe(item);
  });
});

describe("commands", () => {
  const run = (extra: Record<string, unknown>) =>
    nativeItem(tool("Ran command", { command: "bun test", summary: "Run the tests" }, extra));

  it.each([
    ["Droid's last line", blocks("1 fail\n\n[Process exited with code 1]"), "1 fail", 1],
    [
      "Droid's first line",
      blocks("Error: Command failed (exit code: 2)\nno such file"),
      "no such file",
      2,
    ],
    ["the contract", result("1 fail", { exitCode: 1 }), "1 fail", 1],
    ["no code, as for a background command", blocks("Started"), "Started", undefined],
  ])("reads the exit code from %s", (_name, extra, output, exitCode) => {
    const item = run(extra);
    expect(item).toMatchObject({ type: "command_execution", input: "bun test", output });
    expect(item.type === "command_execution" && item.exitCode).toBe(exitCode);
  });

  it("loads an opened row for its exit code, though T3 streams a command's output", () => {
    expect(droidItemFetches(run(closed))).toBe(true);
    expect(droidItemFetches(tool("Frobnicate", {}))).toBeUndefined();
  });

  it("says that a cut output is cut", () => {
    const view = commandOutputView(
      tool("Ran command", { command: "make" }, blocks("[Earlier output truncated]\n\nlast line")),
      false,
    );
    expect(view).toMatchObject({ output: { text: "last line", truncated: true }, running: false });
  });
});

describe("edits", () => {
  it("loads what happened to each file of a patch when its row opens", () => {
    const patch = (input: Record<string, unknown>, extra?: Record<string, unknown>) =>
      nativeItem(
        tool("Edited 2 files", { file_path: "/w/a.ts", operation: "modify", ...input }, extra),
      );
    const files = ["/w/a.ts", "/w/b.ts"];
    expect(droidItemFetches(patch({ files }, closed))).toBe(true);
    // One file's operation is in the input already, and a running patch has nothing to load.
    expect(droidItemFetches(patch({}, closed))).toBe(false);
    expect(droidItemFetches(patch({ files }, { status: "running" }))).toBe(false);
  });

  const hunk = "@@ -1,1 +1,1 @@\n-a\n+b\n";
  const patchOf = (item: OrchestrationV2TurnItem) => {
    const native = nativeItem(item);
    if (native.type !== "file_change") throw new Error("not an edit");
    return toolCallDiff(native, "/w").patch;
  };

  it("shows the diff in Droid's result, on a worker and on an older main thread row", () => {
    const receipt = JSON.stringify({ success: true, file_path: "/w/src/a.ts", unifiedDiff: hunk });
    const input = { file_path: "/w/src/a.ts", old_str: "a", new_str: "b" };
    expect(patchOf(tool("Changed files", input, blocks(receipt)))).toContain(hunk);
    const {
      toolName: _toolName,
      input: _input,
      ...base
    } = tool("", {}) as never as {
      toolName: string;
      input: unknown;
    };
    const change = { ...base, type: "file_change", fileName: "/w/src/a.ts", diffStr: receipt };
    expect(patchOf(change as never)).toContain(hunk);
  });

  it("shows the contract's patch, with every file it names", () => {
    const patch = `diff --git a//w/a.ts b//w/a.ts\n--- a//w/a.ts\n+++ b//w/a.ts\n${hunk}`;
    const changes = [
      { operation: "modify", path: "/w/a.ts" },
      { operation: "delete", path: "/w/b.ts" },
    ];
    const item = tool(
      "Edited 2 files",
      { file_path: "/w/a.ts", operation: "modify" },
      result(patch, {}, { changes }),
    );
    expect(nativeItem(item)).toMatchObject({ changes });
    expect(patchOf(item)).toContain("--- a/a.ts");
  });

  it("falls back to the input when T3 cut the result", () => {
    const cut = blocks('[Earlier output truncated]\n\n"lineNumber":{"new":4}}]}');
    expect(
      patchOf(tool("Changed files", { file_path: "/w/a.ts", old_str: "a", new_str: "b" }, cut)),
    ).toMatch(/-a\n[^]*\+b/);
    expect(patchOf(tool("Changed files", { file_path: "/w/a.ts", content: "x\n" }, cut))).toContain(
      "+x",
    );
  });

  it("keeps the error of a failed edit where the user can read it", () => {
    const failed = { status: "failed", ...blocks("Error: old_str not found") };
    const item = nativeItem(
      tool("Changed files", { file_path: "/w/a.ts", old_str: "a", new_str: "b" }, failed),
    );
    expect(turnItemOutputText(item)).toBe("Error: old_str not found");
    expect(rowText(item)).toContain("Couldn’t edit a.ts");
  });
});

describe("reads", () => {
  const readOf = (text: string, input: Record<string, unknown> = {}) =>
    fileReadExcerpt(
      nativeItem(tool("Read /w/a.ts", { file_path: "/w/a.ts", ...input }, blocks(text))),
    );

  it.each([
    ["numbered lines", "10→const a = 1;\n11→", {}, 10, ["const a = 1;", ""]],
    ["plain lines from an offset", "x\ny", { offset: 4, limit: 2 }, 4, ["x", "y"]],
    [
      "a page of a long file",
      "x\n\n[Showing lines 3-3 of 90 total lines]",
      { offset: 3, limit: 1 },
      3,
      ["x"],
    ],
    [
      "lines whose start T3 cut",
      "[Earlier output truncated]\n\nt b = 2;\n12→const c = 3;",
      {},
      12,
      ["const c = 3;"],
    ],
  ])("shows %s", (_name, text, input, startLine, lines) => {
    expect(readOf(text, input)).toMatchObject({ path: "/w/a.ts", startLine, lines });
  });

  it.each([
    [
      "a note about the file",
      blocks("Read /w/a.ts: lines 1-2 (2 lines, 14 B); the file holds the bytes"),
      "Read lines 1-2 (2 lines, 14 B). Droid doesn’t keep what a script reads.",
    ],
    [
      "no text, as for a read inside a script",
      {},
      "No text to show. Droid doesn’t keep what a script reads.",
    ],
    [
      "the outline of a long file",
      result("5→class A {\n19→class B {"),
      "5→class A {\n19→class B {",
    ],
  ])("does not pass off %s as the file's first lines", (_name, extra, shown) => {
    const item = nativeItem(tool("Read", { file_path: "/w/a.ts" }, extra));
    expect(fileReadExcerpt(item)).toBeNull();
    expect(turnItemOutputText(item)).toBe(shown);
    expect(rowText(item)).toBe("eye: Read w/a.ts");
  });

  it("says nothing about a read that is not done", () => {
    const running = nativeItem(tool("Read", { file_path: "/w/a.ts" }, { status: "running" }));
    expect(turnItemOutputText(running)).toBeNull();
  });
});

describe("searches", () => {
  const search = (text: string) =>
    nativeItem(tool("Searched foo in src", { pattern: "foo", path: "/w/src" }, blocks(text)));
  const match = (line: number, kind = "match") => ({
    path: "/w/src/a.ts",
    line,
    text: "foo",
    kind,
  });

  it.each([
    ["JSON", JSON.stringify([match(3), match(4, "context")])],
    ["ripgrep's text", "/w/src/a.ts:3:foo"],
  ])("lists matches from %s", (_name, text) => {
    expect(search(text)).toMatchObject({
      type: "file_search",
      pattern: "foo",
      results: [{ fileName: "/w/src/a.ts", line: 3, preview: "foo" }],
    });
  });

  it("lists every match of a search without lines around them", () => {
    expect(search("/w/src/a.ts:3:foo\n/w/src/a.ts:9:foo: 12: x\n/w/src/b.ts:1:foo")).toMatchObject({
      results: [
        { fileName: "/w/src/a.ts", line: 3, preview: "foo" },
        { fileName: "/w/src/a.ts", line: 9, preview: "foo: 12: x" },
        { fileName: "/w/src/b.ts", line: 1, preview: "foo" },
      ],
    });
  });

  it("keeps the matches after a cut and says some are missing", () => {
    const whole = JSON.stringify([match(1), match(2), match(3)]);
    const item = search(`[Earlier output truncated]\n\n${whole.slice(20)}`);
    expect(item.type === "file_search" && item.results).toEqual([
      { fileName: "/w/src", preview: "Earlier results not shown" },
      { fileName: "/w/src/a.ts", line: 2, preview: "foo" },
      { fileName: "/w/src/a.ts", line: 3, preview: "foo" },
    ]);
  });

  it("keeps a list of files whose middle is missing", () => {
    expect(search("/w/src/a.ts\n(512 bytes left out)\n/w/src/my dir/b.ts")).toMatchObject({
      results: [
        { fileName: "/w/src/a.ts" },
        { fileName: "/w/src", preview: "(512 bytes left out)" },
        { fileName: "/w/src/my dir/b.ts" },
      ],
    });
  });

  it.each(["[]", "No matches found"])("says when nothing matched: %s", (text) => {
    expect(turnItemOutputText(search(text))).toBe("No matches.");
  });
});

describe("web", () => {
  it("links the results of a search", () => {
    const text =
      'Web Search Results for: "acp"\n\n**Schema**\n   URL: https://example.com/schema\n   Published: 2026-11-09\n   \n   The schema.\n\n---\nFound 1 results';
    expect(
      nativeItem(tool("Searched acp", { query: "acp", numResults: 1 }, blocks(text))),
    ).toMatchObject({
      type: "web_search",
      results: [{ title: "Schema", url: "https://example.com/schema", snippet: "The schema." }],
    });
  });

  it("keeps a result whose address Droid shortened, without linking it", () => {
    const text =
      'Web Search Results for: "acp"\n\n**Long one**\n   URL: example.com/very/long/pa...\n   \n   See https://x.dev.\n\n---\nFound 1 results';
    const item = nativeItem(tool("Web search: acp", { query: "acp" }, result(text)));
    expect(item).toMatchObject({
      results: [
        { title: "Long one", url: "example.com/very/long/pa...", snippet: "See https://x.dev." },
      ],
    });
    expect(item.type === "web_search" && resolveExternalWebLinkHref(item.results?.[0]?.url)).toBe(
      null,
    );
  });
});

describe("messages", () => {
  it("shows the message and not the receipt or the session id", () => {
    const item = nativeItem(
      tool(
        "Message to the orchestrator",
        { sessionId: "5f1c", message: "Done" },
        blocks('{"message":"queued"}'),
      ),
    );
    expect(item).toMatchObject({ input: { message: "Done" } });
    expect(turnItemOutputText(item)).toBeNull();
  });
});

describe("rows", () => {
  const at = (id: string, native: string, item: OrchestrationV2TurnItem) =>
    rowOf({ ...item, id, nativeItemRef: { ...item.nativeItemRef, nativeId: native } } as never);

  it("puts a script's calls under it", () => {
    const code = "// @script: Update both files\nawait tools.Edit({})";
    const rows = nativeRows([
      at("script", "d:tool:call_a_0", tool("Update both files", { script: code }, closed)),
      at("edit", "d:tool:call_a_0_1", tool("Changed files", { file_path: "/w/a.ts", content: "" })),
      at("unknown", "d:tool:call_a_0_2", tool("Frobnicate", {})),
      at("direct", "d:tool:call_a_1", tool("Ran command", { command: "ls" })),
    ]);
    const entries = deriveTimelineEntriesFromVisibleTurnItems({
      visibleTurnItems: rows,
      optimisticMessages: [],
    }).flatMap((entry) => (entry.kind === "work" ? [entry.entry] : []));
    const { listed, calls } = nestScriptCalls(entries);
    expect(listed.map(({ id }) => id)).toEqual(["script", "direct"]);
    expect(calls.get("script" as never)?.map(({ id }) => id)).toEqual(["edit", "unknown"]);
    const [script] = rows;
    expect(script?.item.type === "dynamic_tool" && scriptTitle(script.item.input)).toBe(
      "Update both files",
    );
  });

  it("keeps a row's identity when only another row changed", () => {
    const [first, second] = [
      at("a", "d:tool:call_a_0", tool("Update", { script: "x()" })),
      at("b", "d:tool:call_a_0_1", tool("Ran command", { command: "ls" })),
    ];
    const before = nativeRows([first!, second!]);
    const after = nativeRows([first!, second!, at("c", "d:tool:call_b_0", tool("Read", {}))]);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });
});

describe("isWorkstreamsProvider", () => {
  const provider = (driver: string, ...options: ReadonlyArray<string>) =>
    ({
      driver,
      models: [{ capabilities: { optionDescriptors: options.map((id) => ({ id })) } }],
    }) as never;

  it("knows the bridge by its options and leaves other agents alone", () => {
    expect(isWorkstreamsProvider(provider("acpRegistry", "autonomy", "agent_model"))).toBe(true);
    // Droid's own agent has the first option only.
    expect(isWorkstreamsProvider(provider("acpRegistry", "autonomy"))).toBe(false);
    expect(isWorkstreamsProvider(provider("codex", "autonomy", "agent_model"))).toBe(false);
  });
});
