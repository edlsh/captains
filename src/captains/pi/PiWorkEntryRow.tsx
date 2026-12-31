import {
  turnItemDetailRevision,
  turnItemNeedsDetailFetch,
  turnItemOutputImages,
  turnItemOutputText,
} from "@t3tools/client-runtime/work-log/item-detail";
import type { OrchestrationV2ProjectedTurnItem } from "../contracts";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useSyncLayout } from "@legendapp/list/react";
import * as DateTime from "effect/DateTime";
import { BotIcon, ChevronRightIcon, CodeIcon, XIcon } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  Suspense,
  use,
  useState,
} from "react";

import { useRenderedAppearance } from "../../../hooks/useTheme";
import { cn } from "../../../lib/utils";
import { workEntryDisplayIndicatesToolFailure } from "../../../session-logic";
import { useTurnItemDetail } from "../../../state/queries";
import { ChatMarkdownAssetImage } from "../../chat/ChatMarkdownMedia";
import { HighlightedTokens } from "../../chat/HighlightedTokens";
import {
  TimelineRowCtx,
  type TimelineWorkEntry,
  WorkGroupViewCtx,
} from "../../chat/timelineRowContext";
import { TimelineRowTimestamp } from "../../chat/TimelineRowParts";
import { SimpleWorkEntryRow } from "../../chat/TimelineWorkEntryRow";
import { TurnItemDetailStatus } from "../../chat/V2ItemInspector";
import { WorkLogDetails, WorkLogRow } from "../../chat/WorkLog";
import { RenderErrorBoundary } from "../../RenderErrorBoundary";
import { InlineButton } from "../../ui/button";
import { droidRowLabel } from "../droid/rows.logic";
import { browseCallLabel } from "./browse.logic";
import {
  callName,
  countToolNames,
  mobileActivity,
  nestScriptCalls,
  scriptCode,
  scriptExtras,
  scriptItem,
  type ScriptModelCall,
  scriptOutput,
  scriptTitle,
  todoCallLabel,
} from "./pi.logic";

type ScriptCalls = ReadonlyMap<string, ReadonlyArray<TimelineWorkEntry>>;

const NO_CALLS: ReadonlyArray<TimelineWorkEntry> = [];
const ScriptCallsCtx = createContext<ScriptCalls>(new Map());

/** Rows read their calls from context, so a finished call reaches its script in a virtualized list. */
export function PiScriptGroup({
  entries,
  children,
}: {
  entries: ReadonlyArray<TimelineWorkEntry>;
  children: (listed: TimelineWorkEntry[]) => ReactNode;
}) {
  const { listed, calls } = nestScriptCalls(entries);
  return <ScriptCallsCtx value={calls}>{children(listed)}</ScriptCallsCtx>;
}

/** T3's work row, with Pi's codemode scripts, todo calls and browse calls drawn from what they hold. */
export function PiWorkEntryRow(props: ComponentProps<typeof SimpleWorkEntryRow>) {
  const script = scriptItem(props.workEntry);
  if (script) return <ScriptRow {...props} script={script} />;
  const item = props.workEntry.projectedItem?.item;
  const label =
    props.displayLabel ?? todoCallLabel(item) ?? browseCallLabel(item) ?? droidRowLabel(item);
  return <SimpleWorkEntryRow {...props} displayLabel={label} />;
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

function ScriptRow({
  workEntry,
  workspaceRoot,
  groupAnchorKey,
  script,
}: ComponentProps<typeof SimpleWorkEntryRow> & { script: OrchestrationV2ProjectedTurnItem }) {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const calls = use(ScriptCallsCtx).get(script.item.id) ?? NO_CALLS;
  const expandedEntries = (groupView?.state ?? ctx.workGroupViewState).expandedEntries;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(workEntry.id));
  const syncLayout = useSyncLayout();
  const toggle = () => {
    if (groupView) groupView.onToggleEntry();
    else if (groupAnchorKey !== undefined) ctx.onToggleWorkEntry(groupAnchorKey);
    if (expanded) expandedEntries.delete(workEntry.id);
    else expandedEntries.add(workEntry.id);
    setExpanded(!expanded);
    syncLayout();
  };

  const { item } = script;
  const running = workEntry.toolLifecycleStatus === "inProgress";
  const failed = workEntryDisplayIndicatesToolFailure(workEntry);
  const failedCalls = calls.filter(workEntryDisplayIndicatesToolFailure).length;
  const names = countToolNames(calls.map(callName));
  const title =
    (item.type === "dynamic_tool" ? scriptTitle(item.input) : null) ??
    (names || (running ? "Running script" : "Ran script"));
  const facts = [
    calls.length > 0 ? plural(calls.length, "call") : null,
    failedCalls > 0 ? `${failedCalls} failed` : null,
    item.startedAt && item.completedAt
      ? formatDuration(
          DateTime.toEpochMillis(item.completedAt) - DateTime.toEpochMillis(item.startedAt),
        )
      : null,
  ].filter((fact) => fact !== null);

  return (
    <WorkLogRow
      data-work-entry-id={workEntry.id}
      data-v2-item-type={item.type}
      data-v2-item-visibility={script.visibility}
      onClick={toggle}
      toggle={{
        role: "button",
        tabIndex: 0,
        "aria-expanded": expanded,
        "aria-label": [title, ...facts, failed ? "script failed" : null].filter(Boolean).join(", "),
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
          if (event.target !== event.currentTarget) return;
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          toggle();
        },
      }}
      icon={
        <CodeIcon
          className={cn("size-4 stroke-2", failed ? "text-destructive" : "text-icon-muted")}
        />
      }
      label={
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 truncate">{title}</span>
          {facts.length > 0 ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {facts.join(" · ")}
            </span>
          ) : null}
        </span>
      }
      trailing={
        <>
          <TimelineRowTimestamp
            createdAt={workEntry.createdAt}
            timestampFormat={ctx.timestampFormat}
            className="leading-6"
          />
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3 shrink-0 text-icon-muted transition-transform duration-200",
              expanded
                ? "rotate-90 opacity-70"
                : "opacity-0 group-hover/timeline-row:opacity-70 group-focus-within/timeline-row:opacity-70 pointer-coarse:opacity-70",
            )}
          />
        </>
      }
    >
      {expanded ? (
        <WorkLogDetails kind="panel">
          <ScriptDetails
            script={script}
            calls={calls}
            workspaceRoot={workspaceRoot}
            groupAnchorKey={groupAnchorKey}
          />
        </WorkLogDetails>
      ) : null}
    </WorkLogRow>
  );
}

function ScriptDetails({
  script,
  calls,
  workspaceRoot,
  groupAnchorKey,
}: {
  script: OrchestrationV2ProjectedTurnItem;
  calls: ReadonlyArray<TimelineWorkEntry>;
  workspaceRoot: string | undefined;
  groupAnchorKey: string | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const fetches = turnItemNeedsDetailFetch(script.item);
  const detail = useTurnItemDetail(
    fetches
      ? {
          environmentId: ctx.activeThreadEnvironmentId,
          threadId: script.sourceThreadId,
          itemId: script.sourceItemId,
          revision: turnItemDetailRevision(script.item),
        }
      : null,
    ctx.turnItemSource?.detail,
  );
  const fetched = detail.data?.item;
  const item = fetched?.type === "dynamic_tool" ? fetched : script.item;
  if (item.type !== "dynamic_tool" || script.item.type !== "dynamic_tool") return null;
  // A running script is fetched once, so the row's own copy can hold more of the code.
  const code = scriptCode(script.item.input) ?? scriptCode(item.input);
  const text = turnItemOutputText(item);
  const output = text === null ? null : scriptOutput(text);
  // pi-t3 adds a mobile card only to text-only results. We already render its calls below.
  const images = text && mobileActivity.test(text) ? [] : turnItemOutputImages(item);
  const extras = scriptExtras(item.output);
  return (
    <div className="space-y-2 pt-1 text-xs">
      {code ? <CodeBlock code={code} /> : null}
      {calls.length > 0 || extras.modelCalls.length > 0 ? (
        <div role="group" aria-label="Calls">
          {calls.map((entry) => (
            <PiWorkEntryRow
              key={entry.id}
              workEntry={entry}
              workspaceRoot={workspaceRoot}
              {...(groupAnchorKey === undefined ? {} : { groupAnchorKey })}
            />
          ))}
          {extras.modelCalls.map((call) => (
            <ModelCallRow key={call.key} call={call} />
          ))}
          {extras.omitted > 0 ? (
            <p className="ps-7.5 text-muted-foreground">
              {plural(extras.omitted, "more model call")}
            </p>
          ) : null}
        </div>
      ) : null}
      {images.map((resource) => (
        <ChatMarkdownAssetImage
          key={resource.index}
          environmentId={ctx.activeThreadEnvironmentId}
          resource={resource}
          alt="Script output"
          maxHeightRem={16}
          onImageExpand={ctx.onImageExpand}
        />
      ))}
      {output?.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- parts of one finished result never move
        <Panel key={index} label={`Output ${index + 1} of ${output.length}`}>
          <Highlighted code={part.text} language={part.json ? "json" : null} />
        </Panel>
      ))}
      {fetches && fetched == null ? (
        <TurnItemDetailStatus
          pending={detail.isPending}
          error={detail.error}
          unavailable={detail.data?.item === null}
        />
      ) : null}
      {extras.fullOutputPath ? (
        <p className="wrap-anywhere text-muted-foreground select-text">
          Output was cut. Full text: <span className="font-mono">{extras.fullOutputPath}</span>
        </p>
      ) : null}
    </div>
  );
}

function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label={label}
      className="max-h-80 overflow-auto rounded-lg border border-border bg-code px-3 py-1.5 font-mono text-(length:--font-size-code,var(--text-xs)) leading-relaxed whitespace-pre-wrap wrap-anywhere select-text"
    >
      {children}
    </div>
  );
}

const COLLAPSED_LINES = 8;

function CodeBlock({ code }: { code: string }) {
  const [open, setOpen] = useState(false);
  const lines = code.split("\n");
  const hidden = lines.length - COLLAPSED_LINES;
  // One extra line is not worth a button.
  const cut = hidden > 1 && !open;
  return (
    <div>
      <Panel label="Script">
        <Highlighted
          code={cut ? lines.slice(0, COLLAPSED_LINES).join("\n") : code}
          language="typescript"
        />
      </Panel>
      {hidden > 1 ? (
        <InlineButton
          className="mt-1"
          tone="muted"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : `Show ${plural(hidden, "more line")}`}
        </InlineButton>
      ) : null}
    </div>
  );
}

// Tokenizing blocks the page, and nobody reads this much output for its colors.
const MAX_HIGHLIGHTED_CHARS = 20_000;

function Highlighted({ code, language }: { code: string; language: "json" | "typescript" | null }) {
  const theme = useRenderedAppearance();
  if (language === null || code.length > MAX_HIGHLIGHTED_CHARS) return code;
  return (
    <RenderErrorBoundary fallback={code} resetKeys={[code]}>
      <Suspense fallback={code}>
        <HighlightedTokens code={code} language={language} theme={theme} />
      </Suspense>
    </RenderErrorBoundary>
  );
}

function ModelCallRow({ call }: { call: ScriptModelCall }) {
  const failed = call.status === "error";
  const facts = [
    call.durationMs === null ? null : formatDuration(call.durationMs),
    call.cost === null ? null : `$${call.cost.toFixed(call.cost < 0.01 ? 5 : 2)}`,
  ].filter((fact) => fact !== null);
  return (
    <WorkLogRow
      icon={
        failed ? (
          <XIcon className="size-4 stroke-2 text-destructive" />
        ) : (
          <BotIcon className="size-4 stroke-2 text-icon-muted" />
        )
      }
      label={
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="shrink-0">{call.name}</span>
          <span
            className={cn(
              "min-w-0 truncate font-mono text-xs",
              failed ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {call.error ?? call.args}
          </span>
        </span>
      }
      trailing={
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {facts.join(" · ")}
        </span>
      }
    />
  );
}
