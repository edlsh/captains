import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { buildThreadRouteParams } from "../../../threadRoutes";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { SideThreadOpenIntent } from "@t3tools/client-runtime/side-thread";
import { useNavigate } from "@tanstack/react-router";
import {
  CircleAlertIcon,
  CircleDashedIcon,
  CircleIcon,
  CircleSlashIcon,
  FileTextIcon,
  MessageCircleQuestionIcon,
  SquareIcon,
} from "lucide-react";
import { useState } from "react";

import { useSideThreadTrigger } from "../../../hooks/useSideThreadTrigger";
import { useFormattingLocale } from "../../../i18n/I18nProvider";
import { useOwnerWindow } from "../../../lib/ownerWindow";
import { openSideThread } from "../../../lib/sideChatPane";
import { cn, newMessageId } from "../../../lib/utils";
import { requestWorkspaceFocus } from "../../../lib/workspaceFocus";
import { useEnvironmentScope } from "../../../state/session";
import { threadEnvironment } from "../../../state/threads";
import { useOrchestrationCommand } from "../../../state/use-orchestration-command";
import { ThreadDetailsControl, ThreadDetailsMoreButton } from "../../chat/ThreadDetailsControl";
import { ThreadDetailsSection } from "../../chat/ThreadDetailsSection";
import { UsageRow } from "../../chat/ThreadDetailsUsage";
import { openFileLinkFromChat } from "../../files/FilePreviewDialog";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Spinner } from "../../ui/spinner";
import { toastManager } from "../../ui/toast";
import type { ScopedThreadRef } from "../contracts";
import { showRequest } from "./showRequest";
import { useWorkstreamDocuments, type Workstream } from "./useWorkstream";
import {
  agentsHeading,
  formatCost,
  type AgentState,
  type WorkstreamAgent,
} from "./workstream.logic";

const SHOWN_AT_FIRST = 6;

const STATE: Readonly<
  Record<AgentState, { label: string; icon: typeof CircleIcon; className: string }>
> = {
  waiting: {
    label: "Waiting for you",
    icon: MessageCircleQuestionIcon,
    className: "text-info-foreground",
  },
  working: { label: "Working", icon: CircleDashedIcon, className: "text-info" },
  failed: { label: "Failed", icon: CircleAlertIcon, className: "text-destructive" },
  idle: { label: "Idle", icon: CircleIcon, className: "text-muted-foreground/60" },
  stopped: { label: "Stopped", icon: CircleSlashIcon, className: "text-muted-foreground/60" },
};

const requestLabel = (request: NonNullable<WorkstreamAgent["request"]>) =>
  request.kind === "question" ? "Answer" : "Review";

function RequestButton({ agent }: { readonly agent: WorkstreamAgent }) {
  const { document: doc } = useOwnerWindow();
  const { request } = agent;
  if (request === null) return null;
  const label = requestLabel(request);
  return (
    <ThreadDetailsControl
      part="meta"
      tone="primary"
      aria-label={
        request.kind === "question"
          ? `Answer ${agent.title}'s question`
          : `Review what ${agent.title} wants to do`
      }
      onClick={() => showRequest(doc, request)}
    >
      {label}
    </ThreadDetailsControl>
  );
}

/** Sends a slash command to the thread. T3 holds it back while a turn is open. */
function useSendCommand({ thread }: Workstream, threadRef: ScopedThreadRef) {
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [sending, setSending] = useState(false);
  const send = async (command: string, failure: string) => {
    setSending(true);
    const result = await startTurn({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        message: { messageId: newMessageId(), role: "user", text: command, attachments: [] },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
      },
    });
    setSending(false);
    if (result._tag === "Failure") toastManager.add({ type: "error", title: failure });
  };
  return { sending, send };
}

function StopButton({
  agent,
  workstream,
  threadRef,
}: {
  readonly agent: WorkstreamAgent;
  readonly workstream: Workstream;
  readonly threadRef: ScopedThreadRef;
}) {
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const { sending, send } = useSendCommand(workstream, threadRef);
  const { stopCommand } = agent;
  if (stopCommand === null || !canOperate) return null;
  return (
    <SharedTooltipTrigger
      render={
        <ThreadDetailsControl
          part="icon"
          tone="destructive"
          aria-label={`Stop ${agent.title}`}
          disabled={sending || agent.stopQueued}
          onClick={() => void send(stopCommand, `Could not stop ${agent.title}`)}
        />
      }
      label={workstream.thread.busy ? "Stop when the orchestrator's turn ends" : "Stop this agent"}
      side="left"
    >
      {sending ? (
        <Spinner aria-hidden size="xs" />
      ) : (
        <SquareIcon aria-hidden className="size-3 fill-current" />
      )}
    </SharedTooltipTrigger>
  );
}

function AgentRow({
  agent,
  workstream,
  threadRef,
}: {
  readonly agent: WorkstreamAgent;
  readonly workstream: Workstream;
  readonly threadRef: ScopedThreadRef;
}) {
  const navigate = useNavigate();
  const { document: doc } = useOwnerWindow();
  const trigger = useSideThreadTrigger();
  const { childThreadId, state } = agent;
  const { label, icon: StateIcon, className } = STATE[state];
  const open = (intent: SideThreadOpenIntent) => {
    if (childThreadId === null) return;
    const opened = openSideThread({
      threadRef: scopeThreadRef(threadRef.environmentId, childThreadId),
      panelRef: threadRef,
      intent,
      navigate: (target) =>
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(target),
        }),
    });
    if (opened === "panel") requestWorkspaceFocus({ area: "panel" }, doc);
  };
  const detail = agent.stopQueued ? "Stops after this turn" : (agent.error ?? agent.model);
  return (
    <li
      data-agent-state={state}
      className={cn(
        "group flex min-w-0 items-center gap-1 rounded-lg pe-1.5",
        state === "waiting" && "bg-info/8 dark:bg-info/16",
      )}
    >
      <ThreadDetailsControl
        multiline
        className="min-w-0 flex-1 shrink"
        disabled={childThreadId === null}
        title={agent.error ?? undefined}
        {...(childThreadId === null ? {} : trigger(open))}
      >
        <StateIcon aria-hidden className={cn("size-4 self-start", className)} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-4">
          <span className="truncate">{agent.title}</span>
          {detail ? (
            <span
              className={cn(
                "truncate text-xs font-normal text-muted-foreground",
                agent.error !== null && "text-destructive",
              )}
            >
              {detail}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 text-2xs font-medium text-muted-foreground",
            agent.request !== null && "sr-only",
          )}
        >
          {label}
        </span>
      </ThreadDetailsControl>
      <RequestButton agent={agent} />
      <StopButton agent={agent} workstream={workstream} threadRef={threadRef} />
    </li>
  );
}

/** The rows under T3's own lineage heading, in place of its list of the same agents. */
export function WorkstreamAgents({
  workstream,
  threadRef,
}: {
  readonly workstream: Workstream;
  readonly threadRef: ScopedThreadRef;
}) {
  const [expanded, setExpanded] = useState(false);
  const { agents } = workstream;
  const active = agents.filter(({ state }) => state === "waiting" || state === "working").length;
  const shown = expanded ? agents : agents.slice(0, Math.max(SHOWN_AT_FIRST, active));
  const hidden = agents.length - Math.max(SHOWN_AT_FIRST, active);
  return (
    <>
      <ul aria-label="Agents" className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
        {shown.map((agent) => (
          <AgentRow key={agent.id} agent={agent} workstream={workstream} threadRef={threadRef} />
        ))}
      </ul>
      {hidden > 0 ? (
        <ThreadDetailsMoreButton
          expanded={expanded}
          remaining={hidden}
          onToggle={() => setExpanded((value) => !value)}
        />
      ) : null}
    </>
  );
}

/** One line for a card too short to list the agents. */
export function WorkstreamSummary({ workstream }: { readonly workstream: Workstream }) {
  const { agents } = workstream;
  const waiting = agents.find(({ request }) => request !== null);
  const working = agents.filter(({ state }) => state === "working").length;
  if (agents.length === 0) return null;
  return (
    <ThreadDetailsSection
      headingId="thread-details-workstream-heading"
      title={agentsHeading(agents)}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="flex h-6 min-w-0 items-center gap-2 px-2.5 text-xs">
        <span className="shrink-0 text-muted-foreground">Agents</span>
        <span className="min-w-0 flex-1 truncate text-foreground/80">
          {waiting
            ? `${waiting.title} is waiting for you`
            : `${working} of ${agents.length} working`}
        </span>
        {waiting ? <RequestButton agent={waiting} /> : null}
      </div>
    </ThreadDetailsSection>
  );
}

export function WorkstreamDocuments({
  workstream,
  threadRef,
}: {
  readonly workstream: Workstream;
  readonly threadRef: ScopedThreadRef;
}) {
  const [expanded, setExpanded] = useState(false);
  const documents = useWorkstreamDocuments(threadRef.environmentId, workstream);
  const { docsRoot } = workstream;
  if (docsRoot === null || documents.length === 0) return null;
  const toReview = documents.filter(({ review }) => review !== null).length;
  const first = Math.max(SHOWN_AT_FIRST, toReview);
  return (
    <ThreadDetailsSection
      headingId="thread-details-documents-heading"
      title={toReview > 0 ? `Documents · ${toReview} to review` : "Documents"}
      data-thread-relationships-panel
    >
      <div>
        <ul aria-label="Documents" className="flex max-h-64 flex-col overflow-y-auto">
          {(expanded ? documents : documents.slice(0, first)).map((document) => {
            const note = document.review?.note ?? document.review?.heading ?? null;
            return (
              <li key={document.path}>
                <ThreadDetailsControl
                  multiline={note !== null}
                  title={document.path}
                  onClick={() =>
                    openFileLinkFromChat(threadRef, `${docsRoot}/${document.path}`, undefined)
                  }
                >
                  <FileTextIcon
                    aria-hidden
                    className={cn(
                      "size-4 self-start text-muted-foreground",
                      note === null && "self-center",
                      document.review !== null && "text-info-foreground",
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-4">
                    <span className="truncate">{document.name}</span>
                    {note ? (
                      <span className="line-clamp-2 text-xs font-normal whitespace-normal text-muted-foreground">
                        {note}
                      </span>
                    ) : null}
                  </span>
                  {document.review !== null ? (
                    <span className="shrink-0 text-2xs font-medium text-info-foreground">
                      Review
                    </span>
                  ) : document.folder ? (
                    <span className="max-w-24 shrink-0 truncate text-2xs font-normal text-muted-foreground">
                      {document.folder}
                    </span>
                  ) : null}
                </ThreadDetailsControl>
              </li>
            );
          })}
        </ul>
        {documents.length > first ? (
          <ThreadDetailsMoreButton
            expanded={expanded}
            remaining={documents.length - first}
            onToggle={() => setExpanded((value) => !value)}
          />
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

/** T3 keeps the cost an agent reports with its context use, but shows it nowhere. */
export function WorkstreamCost({ cost }: { readonly cost: ContextWindowSnapshot["cost"] }) {
  const locale = useFormattingLocale();
  if (!cost) return null;
  const { label, value } = formatCost(cost, locale);
  return (
    <UsageRow
      label={label}
      fill={null}
      tone={null}
      value={value}
      tooltip={<span className="text-foreground">Used by this workstream so far</span>}
    />
  );
}

const COMPACTION = { queued: "Compacts after this turn", running: "Compacting…" };

/** The cell after T3's context row, and a line below it while there is something to wait for. */
export function WorkstreamCompact({
  workstream,
  threadRef,
}: {
  readonly workstream: Workstream;
  readonly threadRef: ScopedThreadRef;
}) {
  const { sending, send } = useSendCommand(workstream, threadRef);
  const { busy, compaction } = workstream.thread;
  return (
    <>
      <SharedTooltipTrigger
        render={
          <ThreadDetailsControl
            part="meta"
            tone="primary"
            className="me-1.5 self-center"
            aria-label="Compact the orchestrator's context"
            disabled={sending || compaction !== null}
            onClick={() => void send("/compact", "Could not compact the context")}
          />
        }
        label={
          busy
            ? "Summarize the orchestrator's conversation when its turn ends"
            : "Summarize the orchestrator's conversation to free up context"
        }
        side="left"
      >
        Compact
      </SharedTooltipTrigger>
      {compaction === null ? null : (
        <output className="col-span-full px-2.5 pb-1 text-muted-foreground">
          {COMPACTION[compaction]}
        </output>
      )}
    </>
  );
}
