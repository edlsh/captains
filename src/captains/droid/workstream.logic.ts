import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { formatSubagentDisplayTitle } from "@t3tools/client-runtime/state/subagent-display";
import { selectLatestSubagentsByChildThread } from "@t3tools/client-runtime/state/thread-relationships";
import { resolveActiveThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import * as DateTime from "effect/DateTime";

import type { TaskListPlan } from "../../../session-logic";
import {
  type ModelSelection,
  NodeId,
  PlanId,
  type RuntimeRequestId,
  type ThreadId,
} from "../contracts";
import { isRecord } from "../pi/pi.logic";

// What T3 itself knows

export interface ThreadAgent {
  readonly id: string;
  readonly childThreadId: ThreadId | null;
  readonly title: string | null;
  /** Every name T3 recorded for it, the first of which its thread keeps. */
  readonly recordedTitles: ReadonlyArray<string>;
  readonly status: ThreadStructure["subagents"][number]["status"];
  /** When T3 ended it, in milliseconds. Null while it runs. */
  readonly endedAt: number | null;
  readonly result: string | null;
}

export interface ThreadRequest {
  readonly requestId: RuntimeRequestId;
  readonly kind: "question" | "approval";
  readonly toolCallId: string | null;
  readonly questions: ReadonlyArray<string>;
}

export interface WorkstreamThread {
  readonly instanceId: string;
  readonly threadId: ThreadId;
  /** The bridge's session id, which names its status file. */
  readonly sessionId: string | null;
  /**
   * Whether T3 holds a session with the bridge. T3 can still hold one after the bridge crashed, so
   * a live thread can have an old status file.
   */
  readonly live: boolean;
  /** Whether a turn of the orchestrator is open. T3 holds slash commands back until it ends. */
  readonly busy: boolean;
  /** Messages T3 holds back until then. */
  readonly queued: ReadonlyArray<string>;
  /** A `/compact` that T3 holds back, or a compaction of the orchestrator's context that runs. */
  readonly compaction: "queued" | "running" | null;
  readonly runtimeMode: ThreadStructure["thread"]["runtimeMode"];
  readonly interactionMode: ThreadStructure["thread"]["interactionMode"];
  readonly agents: ReadonlyArray<ThreadAgent>;
  readonly requests: ReadonlyArray<ThreadRequest>;
}

const SESSION_ID = /^[0-9a-f-]{36}$/i;
const COMPACT = /^\s*\/compact(\s|$)/i;

/** `provider-thread:…:native-thread:<id>`, each part encoded. */
function nativeIdOf(providerThreadId: string | null): string | null {
  const last = providerThreadId?.split(":").at(-1);
  return last ? decodeURIComponent(last) : null;
}

/** The parts of a thread the workstream views read, or null for a thread of another driver. */
export function selectWorkstreamThread(structure: ThreadStructure | null): WorkstreamThread | null {
  if (structure === null) return null;
  const { thread } = structure;
  const { instanceId } = thread.modelSelection;
  const conversation = structure.providerThreads.find(
    (candidate) => candidate.id === thread.activeProviderThreadId,
  );
  if (conversation?.driver !== "acpRegistry" || conversation.providerInstanceId !== instanceId) {
    return null;
  }
  const sessionId = conversation.nativeThreadRef?.nativeId ?? null;
  const session = structure.providerSessions.find(
    (candidate) => candidate.id === conversation.providerSessionId,
  );
  const activeRun = resolveActiveThreadRun(structure);
  const messageOf = (run: ThreadStructure["runs"][number]) =>
    structure.messages.find((message) => message.id === run.userMessageId)?.text;
  const queued = structure.runs.flatMap((run) =>
    run.status === "queued" ? (messageOf(run) ?? []) : [],
  );
  const compacting =
    activeRun !== null &&
    (COMPACT.test(messageOf(activeRun) ?? "") ||
      structure.turnItems.some(
        (item) =>
          item.type === "compaction" && item.status === "running" && item.runId === activeRun.id,
      ));
  const records = structure.subagents.filter(
    (agent) => agent.origin === "provider_native" && agent.providerInstanceId === instanceId,
  );
  // An agent that is messaged again gets a second record.
  const agents = selectLatestSubagentsByChildThread(records);
  return {
    instanceId,
    threadId: thread.id,
    sessionId: sessionId !== null && SESSION_ID.test(sessionId) ? sessionId : null,
    live: session !== undefined && session.status !== "stopped" && session.status !== "error",
    busy: activeRun !== null,
    queued,
    compaction: compacting
      ? "running"
      : queued.some((sent) => COMPACT.test(sent))
        ? "queued"
        : null,
    runtimeMode: thread.runtimeMode,
    interactionMode: thread.interactionMode,
    agents: [...agents.values()].map((agent) => ({
      id: nativeIdOf(agent.providerThreadId) ?? agent.id,
      childThreadId: agent.childThreadId,
      title: agent.title,
      recordedTitles: records.flatMap(({ childThreadId, title }) =>
        childThreadId === agent.childThreadId && title !== null ? title : [],
      ),
      status: agent.status,
      endedAt: agent.completedAt === null ? null : DateTime.toEpochMillis(agent.completedAt),
      result: agent.result,
    })),
    requests: structure.runtimeRequests.flatMap((request): ThreadRequest[] => {
      if (request.status !== "pending") return [];
      const item = structure.turnItems.findLast(
        (candidate) =>
          (candidate.type === "user_input_request" || candidate.type === "approval_request") &&
          candidate.requestId === request.id,
      );
      return [
        {
          requestId: request.id,
          kind: request.kind === "user_input" ? "question" : "approval",
          toolCallId: request.nativeRequestRef?.nativeId ?? null,
          questions:
            item?.type === "user_input_request"
              ? item.questions.map(({ question }) => question)
              : [],
        },
      ];
    }),
  };
}

// What the bridge adds, in ~/.local/state/t3-droid-workstreams/status/<session id>.json

export type AgentState = "waiting" | "working" | "failed" | "idle" | "stopped";

interface StatusAgent {
  readonly id: string;
  readonly title: string;
  readonly state: AgentState | null;
  readonly model: string | null;
  readonly effort: string | null;
  readonly archived: boolean;
  readonly error: string | null;
  readonly waitingFor: {
    readonly kind: ThreadRequest["kind"];
    readonly toolCallId: string | null;
    readonly questions: ReadonlyArray<string>;
  } | null;
}

export interface ReviewRequest {
  readonly path: string;
  readonly heading: string | null;
  readonly note: string | null;
}

export interface WorkstreamStatus {
  readonly attached: boolean;
  /** Whether Plan holds the orchestrator and its agents. */
  readonly plan: boolean;
  readonly updatedAt: number;
  readonly docsRoot: string | null;
  readonly agents: ReadonlyArray<StatusAgent>;
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly status: string;
    readonly stage: string | null;
  }>;
  readonly attention: ReadonlyArray<ReviewRequest>;
}

const STATE_ORDER: ReadonlyArray<AgentState> = ["waiting", "working", "failed", "idle", "stopped"];

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const records = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);

function waitingFor(value: unknown): StatusAgent["waitingFor"] {
  if (!isRecord(value) || (value.kind !== "question" && value.kind !== "approval")) return null;
  const questions = Array.isArray(value.questions) ? value.questions : [];
  return {
    kind: value.kind,
    toolCallId: text(value.toolCallId),
    questions: questions.flatMap((question: unknown) => text(question) ?? []),
  };
}

/** Null for a missing, half-known or future file: the views then show what T3 knows. */
export function parseStatus(contents: string | null): WorkstreamStatus | null {
  if (!contents) return null;
  let file: unknown;
  try {
    file = JSON.parse(contents);
  } catch {
    return null;
  }
  if (!isRecord(file) || file.v !== 1) return null;
  const docsRoot = text(file.docsRoot);
  return {
    attached: file.attached === true,
    plan: file.plan === true,
    updatedAt: typeof file.updatedAt === "number" ? file.updatedAt : 0,
    docsRoot: docsRoot !== null && /^(\/|[a-z]:[\\/])/i.test(docsRoot) ? docsRoot : null,
    agents: records(file.agents).flatMap((agent) => {
      const [id, title] = [text(agent.id), text(agent.title)];
      if (id === null || title === null) return [];
      return [
        {
          id,
          title,
          state: STATE_ORDER.find((state) => state === agent.state) ?? null,
          model: text(agent.model),
          effort: text(agent.effort),
          archived: agent.archived === true,
          error: text(agent.error),
          waitingFor: waitingFor(agent.waitingFor),
        },
      ];
    }),
    tasks: records(file.tasks).flatMap((task) => {
      const [id, title] = [text(task.id), text(task.title)];
      if (id === null || title === null) return [];
      return [{ id, title, status: text(task.status) ?? "todo", stage: text(task.stage) }];
    }),
    attention: records(file.attention).flatMap((request) => {
      const path = text(request.path);
      if (path === null) return [];
      return [{ path, heading: text(request.heading), note: text(request.note) }];
    }),
  };
}

// The two together

export interface WorkstreamAgent {
  readonly id: string;
  readonly title: string;
  readonly childThreadId: ThreadId | null;
  readonly state: AgentState;
  /** Model and effort, such as `Opus 5.6 · High`. */
  readonly model: string | null;
  readonly error: string | null;
  /** Set while the agent waits on the user. `requestId` is null until T3 has the request. */
  readonly request: {
    readonly kind: ThreadRequest["kind"];
    readonly requestId: RuntimeRequestId | null;
  } | null;
  /** The message that stops this one agent, or null when there is nothing to stop. */
  readonly stopCommand: string | null;
  /** T3 has that message and sends it when the orchestrator's turn ends. */
  readonly stopQueued: boolean;
}

const T3_STATE: Readonly<Record<ThreadAgent["status"], AgentState>> = {
  pending: "working",
  running: "working",
  waiting: "working",
  idle: "idle",
  completed: "idle",
  failed: "failed",
  cancelled: "stopped",
  interrupted: "stopped",
};

const capitalized = (value: string) => value[0]!.toUpperCase() + value.slice(1);

function findRequest(
  waiting: NonNullable<StatusAgent["waitingFor"]>,
  requests: ReadonlyArray<ThreadRequest>,
): ThreadRequest | undefined {
  return requests.find(
    (request) =>
      request.kind === waiting.kind &&
      (waiting.kind === "approval"
        ? waiting.toolCallId !== null && request.toolCallId === waiting.toolCallId
        : request.questions.some((question) => waiting.questions.includes(question.trim()))),
  );
}

/** T3 cuts a long name when it makes the agent's thread. */
function isRecordedTitle(title: string, recorded: string): boolean {
  const [shown, full] = [title, recorded].map((value) => formatSubagentDisplayTitle(value.trim()));
  return shown === full || (shown!.endsWith("...") && full!.startsWith(shown!.slice(0, -3)));
}

/**
 * The bridge's name for an agent that T3 shows as `title`. T3 keeps the name an agent started with,
 * so this differs after a rename. Null when there is none, or when the user named the thread in T3.
 */
export function currentAgentName(
  thread: WorkstreamThread,
  status: WorkstreamStatus | null,
  childThreadId: ThreadId,
  title: string,
): string | null {
  const agent = thread.agents.find((candidate) => candidate.childThreadId === childThreadId);
  if (!agent?.recordedTitles.some((recorded) => isRecordedTitle(title, recorded))) return null;
  return status?.agents.find(({ id }) => id === agent.id)?.title ?? null;
}

export function workstreamAgents(
  thread: WorkstreamThread,
  status: WorkstreamStatus | null,
): ReadonlyArray<WorkstreamAgent> {
  // A bridge that crashed leaves its last word behind. T3 then ends the agents that were open.
  const reportedState = (agent: StatusAgent | undefined, fromT3: ThreadAgent | undefined) => {
    if (agent === undefined || !thread.live || !status?.attached) return null;
    const open = agent.state === "waiting" || agent.state === "working";
    return open && (fromT3?.endedAt ?? 0) > status.updatedAt ? null : agent.state;
  };
  const reported = new Map(status?.agents.map((agent) => [agent.id, agent]));
  const known = new Map(thread.agents.map((agent) => [agent.id, agent]));
  const titles = new Map<string, number>();
  for (const { title } of reported.values()) {
    titles.set(title.toLowerCase(), (titles.get(title.toLowerCase()) ?? 0) + 1);
  }
  const agents = [...new Set([...reported.keys(), ...known.keys()])].flatMap(
    (id): WorkstreamAgent[] => {
      const [fromBridge, fromT3] = [reported.get(id), known.get(id)];
      if (fromBridge?.archived) return [];
      const state =
        reportedState(fromBridge, fromT3) ?? (fromT3 ? T3_STATE[fromT3.status] : "idle");
      const waiting = state === "waiting" ? (fromBridge?.waitingFor ?? null) : null;
      const title = fromBridge?.title ?? fromT3?.title?.trim();
      // An open request holds the turn, and the turn holds back `/stop`: answering comes first.
      const stoppable =
        thread.live && (state === "working" || (state === "waiting" && !thread.busy));
      // T3's own title can be from before a rename, and two agents can share one. The bridge reads
      // a bare number as a place in its list, and "all" as every agent.
      const nameIsSafe =
        fromBridge !== undefined &&
        titles.get(fromBridge.title.toLowerCase()) === 1 &&
        !/^(#?\d+|all)$|["\n]/i.test(fromBridge.title);
      const stopCommand = stoppable ? `/stop ${nameIsSafe ? `"${fromBridge.title}"` : id}` : null;
      return [
        {
          id,
          title: title || "Agent",
          childThreadId: fromT3?.childThreadId ?? null,
          state,
          model:
            [fromBridge?.model, fromBridge?.effort && capitalized(fromBridge.effort)]
              .filter(Boolean)
              .join(" · ") || null,
          error:
            state === "failed"
              ? (fromBridge?.error ?? fromT3?.result?.trim() ?? null) || null
              : null,
          request:
            waiting === null
              ? null
              : {
                  kind: waiting.kind,
                  requestId: findRequest(waiting, thread.requests)?.requestId ?? null,
                },
          stopCommand,
          stopQueued: stopCommand !== null && thread.queued.includes(stopCommand),
        },
      ];
    },
  );
  return agents.sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state));
}

/**
 * The workstream's tasks as T3's own task list. T3 shows a running step as not started once the
 * orchestrator's turn ends, although the agents go on.
 */
export function workstreamTaskList(
  thread: WorkstreamThread,
  status: WorkstreamStatus | null,
): TaskListPlan | null {
  const steps = (status?.tasks ?? []).flatMap((task): TaskListPlan["steps"][number][] => {
    if (/^(cancel|drop|archiv|delet)/.test(task.status)) return [];
    const notes = [
      task.status === "in_review" ? "in review" : task.status === "blocked" ? "blocked" : null,
      task.stage,
    ].filter((note) => note !== null);
    return [
      {
        id: task.id,
        text: `${task.id} ${task.title}${notes.length > 0 ? ` (${notes.join(", ")})` : ""}`,
        status: /^(done|complete)/.test(task.status)
          ? "completed"
          : /^(todo|pending|backlog|open|blocked)/.test(task.status)
            ? "pending"
            : "running",
      },
    ];
  });
  if (steps.length === 0) return null;
  return {
    id: PlanId.make(`droid-tasks:${thread.threadId}`),
    threadId: thread.threadId,
    runId: null,
    nodeId: NodeId.make(`droid-tasks:${thread.threadId}`),
    status: "active",
    kind: "todo_list",
    steps,
  };
}

export interface WorkstreamDocument {
  /** Relative to the shared folder. */
  readonly path: string;
  readonly name: string;
  readonly folder: string | null;
  /** Set when an agent asked the user to look at it. */
  readonly review: ReviewRequest | null;
}

/** The shared folder's files, the ones to review first. Tasks have their own list. */
export function workstreamDocuments(
  entries: ReadonlyArray<{ readonly path: string; readonly kind: string }>,
  attention: ReadonlyArray<ReviewRequest>,
): ReadonlyArray<WorkstreamDocument> {
  const reviews = new Map(attention.map((request) => [request.path, request]));
  return entries
    .filter(
      ({ path, kind }) => kind === "file" && !path.startsWith("tasks/") && !/(^|\/)\./.test(path),
    )
    .map(({ path }) => {
      const slash = path.lastIndexOf("/");
      return {
        path,
        name: path.slice(slash + 1),
        folder: slash === -1 ? null : path.slice(0, slash),
        review: reviews.get(path) ?? null,
      };
    })
    .sort(
      (a, b) =>
        Number(b.review !== null) - Number(a.review !== null) || a.path.localeCompare(b.path),
    );
}

export function formatCost(
  cost: { readonly amount: number; readonly currency: string },
  locale: string | undefined,
): { readonly label: string; readonly value: string } {
  const amount = (digits: number) =>
    cost.amount.toLocaleString(locale, { maximumFractionDigits: digits });
  return cost.currency.toLowerCase() === "credits"
    ? { label: "Credits", value: amount(0) }
    : { label: "Cost", value: `${amount(2)} ${cost.currency}` };
}

/** `Agents · 1 needs you, 2 working` */
export function agentsHeading(agents: ReadonlyArray<WorkstreamAgent>): string {
  const count = (state: AgentState) => agents.filter((agent) => agent.state === state).length;
  const [waiting, working] = [count("waiting"), count("working")];
  const parts = [
    ...(waiting > 0 ? [`${waiting} ${waiting === 1 ? "needs" : "need"} you`] : []),
    ...(working > 0 ? [`${working} working`] : []),
  ];
  return parts.length === 0 ? "Agents" : `Agents · ${parts.join(", ")}`;
}

/** T3 shows only the command of an approval. The app name beside it is free to say who asks. */
export function nameApprovals<
  Approval extends { readonly requestId: RuntimeRequestId; readonly appName?: string },
>(
  approvals: Approval[],
  workstream: { readonly agents: ReadonlyArray<WorkstreamAgent> } | null,
): Approval[] {
  if (workstream === null) return approvals;
  return approvals.map((approval) => {
    const agent = workstream.agents.find(
      ({ request }) => request?.requestId === approval.requestId,
    );
    return agent === undefined ? approval : { ...approval, appName: agent.title };
  });
}

/** T3 lists the agents a turn left running under the names they started with. */
export function nameAgentTasks<
  Task extends {
    readonly kind: string;
    readonly description?: string | undefined;
    readonly childThreadId?: ThreadId | undefined;
  },
>(
  tasks: ReadonlyArray<Task>,
  workstream: {
    readonly nameOf: (childThreadId: ThreadId, title: string) => string | null;
  } | null,
): ReadonlyArray<Task> {
  if (workstream === null) return tasks;
  return tasks.map((task) => {
    if (task.kind !== "subagent" || !task.childThreadId || !task.description) return task;
    const description = workstream.nameOf(task.childThreadId, task.description);
    return description === null ? task : { ...task, description };
  });
}

/**
 * Whether the composer says Plan: the user picked it, or Plan still holds the thread. T3 can replace
 * the pick while Plan stays on, and a level picked to end Plan reaches Droid only with a message.
 */
export function showsPlan(
  selection: ModelSelection,
  thread: Pick<WorkstreamThread, "instanceId"> | null,
  status: Pick<WorkstreamStatus, "plan"> | null,
): boolean {
  const picked = selection.options?.some(({ id, value }) => id === "autonomy" && value === "plan");
  // Another provider picked for the next message does not take Plan over.
  return picked === true || (thread?.instanceId === selection.instanceId && status?.plan === true);
}
