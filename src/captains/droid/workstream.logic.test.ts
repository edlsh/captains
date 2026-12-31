import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { ModelSelection } from "../contracts";
import {
  agentsHeading,
  currentAgentName,
  formatCost,
  nameAgentTasks,
  nameApprovals,
  parseStatus,
  selectWorkstreamThread,
  showsPlan,
  workstreamAgents,
  workstreamDocuments,
  workstreamTaskList,
  type WorkstreamThread,
} from "./workstream.logic";

const SESSION = "3c7aad70-574d-40a9-9356-4a766a276a32";
const at = (ms: number) => DateTime.makeUnsafe(ms);
const native = (id: string) =>
  `provider-thread:provider:acpRegistry:provider-instance:droid:native-thread:${id}`;
const subagent = (id: string, extra: Record<string, unknown> = {}) => ({
  id: `node-${id}`,
  origin: "provider_native",
  providerInstanceId: "droid",
  providerThreadId: native(id),
  childThreadId: `child-${id}`,
  title: id,
  status: "running",
  result: null,
  startedAt: at(1),
  updatedAt: at(1),
  completedAt: null,
  ...extra,
});
const structure = (extra: Record<string, unknown> = {}) =>
  ({
    thread: {
      id: "root",
      modelSelection: { instanceId: "droid", model: "opus" },
      activeProviderThreadId: "conversation",
      runtimeMode: "full-access",
      interactionMode: "default",
    },
    providerThreads: [
      {
        id: "conversation",
        driver: "acpRegistry",
        providerInstanceId: "droid",
        providerSessionId: "session",
        nativeThreadRef: { nativeId: SESSION },
      },
    ],
    providerSessions: [{ id: "session", status: "ready" }],
    runs: [],
    messages: [],
    subagents: [],
    runtimeRequests: [],
    turnItems: [],
    ...extra,
  }) as unknown as ThreadStructure;
const select = (extra?: Record<string, unknown>): WorkstreamThread => {
  const thread = selectWorkstreamThread(structure(extra));
  if (thread === null) throw new Error("expected a workstream thread");
  return thread;
};
const status = (extra: Record<string, unknown> = {}) =>
  parseStatus(
    JSON.stringify({ v: 1, updatedAt: 100, attached: true, agents: [], tasks: [], ...extra }),
  );
const reported = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: id,
  state: "working",
  ...extra,
});

describe("selectWorkstreamThread", () => {
  it("ignores threads another driver answers", () => {
    const providerThreads = [{ id: "conversation", driver: "codex", providerInstanceId: "droid" }];
    expect(selectWorkstreamThread(structure({ providerThreads }))).toBeNull();
    expect(selectWorkstreamThread(null)).toBeNull();
  });

  it("reads each agent once, by its Droid session id", () => {
    const { agents } = select({
      subagents: [
        subagent("a", { status: "completed" }),
        subagent("a", { id: "again", startedAt: at(2) }),
        subagent("b", { origin: "app_owned" }),
      ],
    });
    expect(agents.map(({ id, status }) => [id, status])).toEqual([["a", "running"]]);
  });

  it("never reads a file named by anything but a session id", () => {
    const [conversation] = structure().providerThreads;
    const providerThreads = [{ ...conversation, nativeThreadRef: { nativeId: "../../secrets" } }];
    expect(select({ providerThreads }).sessionId).toBeNull();
    expect(select().sessionId).toBe(SESSION);
  });

  it("is live only while T3 has the bridge's session", () => {
    expect(select().live).toBe(true);
    expect(select({ providerSessions: [] }).live).toBe(false);
    expect(select({ providerSessions: [{ id: "session", status: "stopped" }] }).live).toBe(false);
  });

  it("follows a compaction from the queue to its end", () => {
    const compactionWhen = (first: string, second: string, turnItems: unknown[] = []) =>
      select({
        runs: [
          { id: "1", status: first, userMessageId: "m1" },
          { id: "2", status: second, userMessageId: "m2" },
        ],
        messages: [
          { id: "m1", text: "Should I run /compact?" },
          { id: "m2", text: "/compact" },
        ],
        turnItems,
      }).compaction;
    expect(compactionWhen("running", "queued")).toBe("queued");
    expect(compactionWhen("completed", "running")).toBe("running");
    expect(compactionWhen("completed", "completed")).toBeNull();
    // Droid also compacts on its own, in the middle of a turn.
    const compaction = { type: "compaction", status: "running", runId: "1" };
    expect(compactionWhen("running", "completed", [compaction])).toBe("running");
    expect(compactionWhen("running", "completed", [{ ...compaction, status: "completed" }])).toBe(
      null,
    );
  });
});

describe("parseStatus", () => {
  it("rejects what it does not understand", () => {
    for (const contents of [null, "", "{", "[]", '{"v":2,"agents":[]}']) {
      expect(parseStatus(contents)).toBeNull();
    }
  });

  it("drops broken entries and a folder that is not absolute", () => {
    const parsed = status({
      docsRoot: "docs",
      agents: [{ id: "a" }, 4, reported("b", { state: "dancing" })],
      tasks: [{ id: "TASK-1" }, { id: "TASK-2", title: "Two" }],
      attention: "soon",
    });
    expect(parsed?.docsRoot).toBeNull();
    expect(parsed?.agents.map(({ id, state }) => [id, state])).toEqual([["b", null]]);
    expect(parsed?.tasks.map(({ id }) => id)).toEqual(["TASK-2"]);
    expect(parsed?.attention).toEqual([]);
  });
});

describe("workstreamAgents", () => {
  const waiting = reported("a", {
    title: "Payment form",
    state: "waiting",
    model: "Opus 5.6",
    effort: "high",
    waitingFor: { kind: "approval", toolCallId: "tool-1" },
  });
  const approval = {
    id: "request-1",
    status: "pending",
    kind: "command",
    nativeRequestRef: { nativeId: "tool-1" },
  };

  it("takes the current name, model and state from the bridge, waiting agents first", () => {
    const agents = workstreamAgents(
      select({
        subagents: [subagent("b"), subagent("a", { title: "Agent 2" })],
        runtimeRequests: [approval],
      }),
      status({ agents: [reported("b"), waiting] }),
    );
    expect(agents.map(({ title, state }) => [title, state])).toEqual([
      ["Payment form", "waiting"],
      ["b", "working"],
    ]);
    expect(agents[0]).toMatchObject({
      model: "Opus 5.6 · High",
      request: { kind: "approval", requestId: "request-1" },
      childThreadId: "child-a",
    });
    expect(agentsHeading(agents)).toBe("Agents · 1 needs you, 1 working");
  });

  it("finds a question by its text, and not one that is already answered", () => {
    const request = { id: "request-2", kind: "user_input", nativeRequestRef: { nativeId: "x" } };
    const turnItems = [
      {
        type: "user_input_request",
        requestId: "request-2",
        questions: [{ question: "Keep the cards?" }],
      },
    ];
    const file = status({
      agents: [
        reported("a", {
          state: "waiting",
          waitingFor: { kind: "question", questions: ["Keep the cards?"] },
        }),
      ],
    });
    const requestIdFor = (requestStatus: string) =>
      workstreamAgents(
        select({ runtimeRequests: [{ ...request, status: requestStatus }], turnItems }),
        file,
      )[0]?.request?.requestId;
    expect(requestIdFor("pending")).toBe("request-2");
    expect(requestIdFor("resolved")).toBeNull();
  });

  it("does not believe the last word of a bridge that is gone", () => {
    const subagents = [subagent("a", { status: "interrupted" })];
    const file = status({ agents: [waiting] });
    const crashed = workstreamAgents(select({ subagents, providerSessions: [] }), file);
    const detached = workstreamAgents(select({ subagents }), { ...file!, attached: false });
    for (const [agent] of [crashed, detached]) {
      expect(agent).toMatchObject({ title: "Payment form", state: "stopped", request: null });
      expect(agent?.stopCommand).toBeNull();
    }
  });

  it("does not believe it either while T3 still holds the session", () => {
    const file = status({ agents: [waiting] });
    const endedAt = (ms: number) =>
      workstreamAgents(
        select({ subagents: [subagent("a", { status: "failed", completedAt: at(ms) })] }),
        file,
      )[0];
    expect(endedAt(101)).toMatchObject({ state: "failed", request: null, stopCommand: null });
    // The agent went on after T3 last saw it end.
    expect(endedAt(99)).toMatchObject({ state: "waiting" });
  });

  it("shows what T3 knows when there is no file", () => {
    const agents = workstreamAgents(
      select({
        subagents: [subagent("a", { status: "failed", result: "Refused" }), subagent("b")],
      }),
      null,
    );
    expect(agents).toMatchObject([
      { title: "b", state: "working", model: null, stopCommand: "/stop b" },
      { title: "a", state: "failed", error: "Refused", stopCommand: null },
    ]);
  });

  it("leaves out archived agents", () => {
    const file = status({ agents: [reported("a", { archived: true })] });
    expect(workstreamAgents(select({ subagents: [subagent("a")] }), file)).toEqual([]);
  });

  it("stops by name, or by id when the name could mean something else", () => {
    const file = status({
      agents: [
        reported("a", { title: "Scout" }),
        reported("b", { title: "Twin" }),
        reported("c", { title: "twin" }),
        reported("d", { title: "2" }),
        reported("e", { title: "All" }),
        reported("f", { title: 'The "new" one' }),
      ],
    });
    const commands = workstreamAgents(select(), file).map(({ stopCommand }) => stopCommand);
    expect(commands).toEqual([
      '/stop "Scout"',
      "/stop b",
      "/stop c",
      "/stop d",
      "/stop e",
      "/stop f",
    ]);
  });

  it("knows a stop T3 still holds back", () => {
    const file = status({ agents: [reported("a", { title: "Scout" }), reported("b")] });
    const thread = select({
      runs: [
        { id: "1", status: "running", userMessageId: "m1" },
        { id: "2", status: "queued", userMessageId: "m2" },
      ],
      messages: [
        { id: "m1", text: '/stop "b"' },
        { id: "m2", text: '/stop "Scout"' },
      ],
    });
    expect(thread.busy).toBe(true);
    expect(workstreamAgents(thread, file).map(({ stopQueued }) => stopQueued)).toEqual([
      true,
      false,
    ]);
  });

  it("offers no stop that would wait for the user's own answer", () => {
    const file = status({ agents: [waiting] });
    const runs = [{ id: "1", status: "waiting", userMessageId: "m1" }];
    expect(workstreamAgents(select({ runs }), file)[0]?.stopCommand).toBeNull();
    expect(workstreamAgents(select(), file)[0]?.stopCommand).toBe('/stop "Payment form"');
  });
});

describe("workstreamTaskList", () => {
  it("maps Droid's statuses and leaves out canceled tasks", () => {
    const task = (id: string, taskStatus: string, extra = {}) => ({
      id,
      title: "T",
      status: taskStatus,
      ...extra,
    });
    const plan = workstreamTaskList(
      select(),
      status({
        tasks: [
          task("1", "done"),
          task("2", "in_progress", { stage: "research" }),
          task("3", "in_review"),
          task("4", "todo"),
          task("5", "canceled"),
        ],
      }),
    );
    expect(plan?.steps.map((step) => [step.text, step.status])).toEqual([
      ["1 T", "completed"],
      ["2 T (research)", "running"],
      ["3 T (in review)", "running"],
      ["4 T", "pending"],
    ]);
  });

  it("is null without tasks, so T3's own list stays", () => {
    expect(workstreamTaskList(select(), null)).toBeNull();
    expect(workstreamTaskList(select(), status())).toBeNull();
  });
});

describe("workstreamDocuments", () => {
  it("lists files, the ones to review first, without tasks and hidden files", () => {
    const documents = workstreamDocuments(
      [
        { path: "findings", kind: "directory" },
        { path: "findings/a.md", kind: "file" },
        { path: "plan/z.md", kind: "file" },
        { path: "tasks/TASK-1/task.json", kind: "file" },
        { path: ".sync/state", kind: "file" },
      ],
      [{ path: "plan/z.md", heading: null, note: "Please check" }],
    );
    expect(documents.map(({ name, folder, review }) => [name, folder, review?.note])).toEqual([
      ["z.md", "plan", "Please check"],
      ["a.md", "findings", undefined],
    ]);
  });
});

describe("nameApprovals", () => {
  it("names the agent that asks and leaves other threads alone", () => {
    const approvals = [{ requestId: "r1" }, { requestId: "r2" }] as unknown as Parameters<
      typeof nameApprovals
    >[0];
    const agents = [
      { title: "Payment form", request: { kind: "approval", requestId: "r1" } },
    ] as unknown as NonNullable<Parameters<typeof nameApprovals>[1]>["agents"];
    expect(nameApprovals(approvals, { agents }).map(({ appName }) => appName)).toEqual([
      "Payment form",
      undefined,
    ]);
    expect(nameApprovals(approvals, null)).toBe(approvals);
  });
});

describe("nameAgentTasks", () => {
  it("gives running agents their current names and leaves other work alone", () => {
    const task = (kind: string, childThreadId: string | undefined, description: string) =>
      ({ kind, childThreadId, description }) as Parameters<typeof nameAgentTasks>[0][number];
    const tasks = [
      task("subagent", "child-form", "Agent 2"),
      task("subagent", "child-scout", "Checkout scout"),
      task("command", undefined, "Agent 2"),
    ];
    const nameOf = (childThreadId: string) =>
      childThreadId === "child-form" ? "Payment form" : null;
    expect(nameAgentTasks(tasks, { nameOf }).map(({ description }) => description)).toEqual([
      "Payment form",
      "Checkout scout",
      "Agent 2",
    ]);
    expect(nameAgentTasks(tasks, null)).toBe(tasks);
  });
});

describe("showsPlan", () => {
  const selection = (autonomy?: string, instanceId = "droid") =>
    ({
      instanceId,
      model: "opus",
      ...(autonomy === undefined
        ? {}
        : {
            options: [
              { id: "effort", value: "high" },
              { id: "autonomy", value: autonomy },
            ],
          }),
    }) as unknown as ModelSelection;

  it("follows the pick where the file says nothing", () => {
    for (const file of [null, status()]) {
      expect(showsPlan(selection("plan"), select(), file)).toBe(true);
      expect(showsPlan(selection("high"), select(), file)).toBe(false);
      expect(showsPlan(selection(), select(), file)).toBe(false);
    }
    // A new thread that starts with the last pick.
    expect(showsPlan(selection("plan"), null, null)).toBe(true);
  });

  it("stays while Plan holds the thread, whatever T3 has as the pick", () => {
    const held = status({ plan: true });
    for (const pick of ["keep", "high", undefined]) {
      expect(showsPlan(selection(pick), select(), held)).toBe(true);
    }
    expect(showsPlan(selection("high"), select(), status({ plan: true, attached: false }))).toBe(
      true,
    );
  });

  it("goes when the next message goes to another provider", () => {
    expect(showsPlan(selection("high", "other"), select(), status({ plan: true }))).toBe(false);
  });

  it("takes only a real yes from the file", () => {
    for (const plan of ["true", 1, null, false]) {
      expect(showsPlan(selection("high"), select(), status({ plan }))).toBe(false);
    }
  });
});

describe("formatCost", () => {
  it("shows credits whole and money to the cent", () => {
    expect(formatCost({ amount: 4607.4, currency: "credits" }, "en-US")).toEqual({
      label: "Credits",
      value: "4,607",
    });
    expect(formatCost({ amount: 1.239, currency: "USD" }, "en-US").value).toBe("1.24 USD");
  });
});

describe("currentAgentName", () => {
  const named = (title: string, records: ReadonlyArray<Record<string, unknown>>) => {
    const thread = select({ subagents: records.map((record) => subagent("form", record)) });
    const childThreadId = thread.agents[0]!.childThreadId!;
    return {
      renamed: currentAgentName(
        thread,
        status({ agents: [reported("form", { title: "Payment form" })] }),
        childThreadId,
        title,
      ),
      withoutFile: currentAgentName(thread, null, childThreadId, title),
      unknown: currentAgentName(thread, status(), childThreadId, title),
    };
  };

  it("gives the bridge's name for the one an agent started with", () => {
    expect(named("Agent 2", [{ title: "Agent 2" }]).renamed).toBe("Payment form");
  });

  it("keeps T3's name without a status file or when the file leaves the agent out", () => {
    const { withoutFile, unknown } = named("Agent 2", [{ title: "Agent 2" }]);
    expect([withoutFile, unknown]).toEqual([null, null]);
  });

  it("keeps a name the user gave the agent's thread in T3", () => {
    expect(named("My form", [{ title: "Agent 2" }]).renamed).toBeNull();
  });

  it("knows a long first name that T3 cut", () => {
    const title = "Rewrite the payment form so that the card number comes before the name on it";
    expect(named(`${title.slice(0, 69)}...`, [{ title }]).renamed).toBe("Payment form");
  });

  it("knows the first name after a message made a second record with the new one", () => {
    const records = [
      { id: "first", title: "Agent 2", status: "completed" },
      { id: "second", title: "Card form", startedAt: at(5) },
    ];
    expect(named("Agent 2", records).renamed).toBe("Payment form");
    expect(named("Card form", records).renamed).toBe("Payment form");
  });
});
