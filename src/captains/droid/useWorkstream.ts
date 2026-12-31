import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemReadScope, AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import type { ProjectReadFileResult } from "@t3tools/contracts/project";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../../../connection/runtime";
import type { TaskListPlan } from "../../../session-logic";
import { useQuietThreadShellSelector, useThreadStructureValue } from "../../../state/entities";
import { useEnvironmentQueryData } from "../../../state/query";
import { providersIgnoringCheckedAtAtom } from "../../../state/server";
import { useEnvironmentScope } from "../../../state/session";
import type { EnvironmentId, ModelSelection, ScopedThreadRef, ThreadId } from "../contracts";
import { isWorkstreamsProvider } from "./rows.logic";
import {
  currentAgentName,
  parseStatus,
  selectWorkstreamThread,
  showsPlan,
  workstreamAgents,
  workstreamDocuments,
  workstreamTaskList,
  type WorkstreamAgent,
  type WorkstreamDocument,
  type WorkstreamStatus,
  type WorkstreamThread,
} from "./workstream.logic";

const statusFile = (live: boolean) =>
  createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
    label: `droid-workstreams:status:${live ? "live" : "last"}`,
    tag: WS_METHODS.projectsReadFile,
    staleTimeMs: 1_000,
    // The bridge writes at most once a second. Nobody writes for a thread whose bridge is gone.
    ...(live ? { refreshIntervalMs: 2_000 } : {}),
  });
const liveStatusFile = statusFile(true);
const lastStatusFile = statusFile(false);

const documentList = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "droid-workstreams:documents",
  tag: WS_METHODS.projectsListEntries,
  staleTimeMs: 5_000,
  refreshIntervalMs: 15_000,
});

const NO_STATUS_ATOM = Atom.make(null);
const FALSE_ATOM = Atom.make(false);

const providerTest = (test: (provider: ServerProvider) => boolean) =>
  Atom.family((key: string) => {
    const [environmentId, instanceId] = JSON.parse(key) as [EnvironmentId, string];
    return Atom.map(providersIgnoringCheckedAtAtom(environmentId), (providers) =>
      providers.some((provider) => provider.instanceId === instanceId && test(provider)),
    );
  });
const isWorkstreamsAtom = providerTest(isWorkstreamsProvider);
const offersCompactAtom = providerTest(({ slashCommands }) =>
  slashCommands.some(({ name }) => name === "compact"),
);

function useProviderTest(
  test: ReturnType<typeof providerTest>,
  environmentId: EnvironmentId | null,
  instanceId: string | undefined,
) {
  return useAtomValue(
    environmentId === null || instanceId === undefined
      ? FALSE_ATOM
      : test(JSON.stringify([environmentId, instanceId])),
  );
}

const statusAtoms = new WeakMap<object, Atom.Atom<WorkstreamStatus | null>>();

/** The parsed file by value, so reading an unchanged file again renders nothing. */
function statusAtom<E>(
  file: Atom.Atom<AsyncResult.AsyncResult<ProjectReadFileResult, E>>,
): Atom.Atom<WorkstreamStatus | null> {
  let atom = statusAtoms.get(file);
  if (atom === undefined) {
    atom = Atom.map(file, (result) =>
      parseStatus(AsyncResult.getOrElse(result, () => null)?.contents ?? null),
    ).pipe(Atom.withEquality<WorkstreamStatus | null>(Equal.equals));
    statusAtoms.set(file, atom);
  }
  return atom;
}

export interface Workstream {
  readonly thread: WorkstreamThread;
  readonly agents: ReadonlyArray<WorkstreamAgent>;
  readonly taskList: TaskListPlan | null;
  readonly docsRoot: string | null;
  readonly attention: WorkstreamStatus["attention"];
  readonly canCompact: boolean;
  /** The current name of an agent T3 shows as `title`, or null to keep that title. */
  readonly nameOf: (childThreadId: ThreadId, title: string) => string | null;
}

function useWorkstreamStatus(ref: ScopedThreadRef | null) {
  const environmentId = ref?.environmentId ?? null;
  const candidate = useThreadStructureValue(ref, selectWorkstreamThread);
  const isWorkstreams = useProviderTest(isWorkstreamsAtom, environmentId, candidate?.instanceId);
  const thread = isWorkstreams ? candidate : null;
  const canReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const status = useAtomValue(
    environmentId === null || thread === null || thread.sessionId === null || !canReadFiles
      ? NO_STATUS_ATOM
      : statusAtom(
          (thread.live ? liveStatusFile : lastStatusFile)({
            environmentId,
            input: {
              cwd: "~",
              relativePath: `~/.local/state/t3-droid-workstreams/status/${thread.sessionId}.json`,
              allowMissing: true,
            },
          }),
        ),
  );
  return { thread, status };
}

/** What a Droid Workstreams thread shows in its details card; null for any other thread. */
export function useWorkstream(ref: ScopedThreadRef | null): Workstream | null {
  const { thread, status } = useWorkstreamStatus(ref);
  const environmentId = ref?.environmentId ?? null;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const offersCompact = useProviderTest(offersCompactAtom, environmentId, thread?.instanceId);
  if (thread === null) return null;
  return {
    thread,
    agents: workstreamAgents(thread, status),
    taskList: workstreamTaskList(thread, status),
    docsRoot: status?.docsRoot ?? null,
    attention: status?.attention ?? [],
    canCompact: canOperate && offersCompact,
    nameOf: (childThreadId, title) => currentAgentName(thread, status, childThreadId, title),
  };
}

const isKnownThread = (shell: object | null) => shell !== null;

/** Whether the composer says Plan for this selection; `ref` is null for a thread not yet started. */
export function useShowsPlan(ref: ScopedThreadRef | null, selection: ModelSelection): boolean {
  // The server has no details yet of a thread that is still being created.
  const isKnown = useQuietThreadShellSelector(ref, isKnownThread);
  const { thread, status } = useWorkstreamStatus(isKnown ? ref : null);
  return showsPlan(selection, thread, status);
}

/** The current name of an agent T3 shows as `title`, or null to keep that title. */
export function useAgentName(
  parentRef: ScopedThreadRef | null,
  childThreadId: ThreadId | null,
  title: string | null,
): string | null {
  const { thread, status } = useWorkstreamStatus(parentRef);
  return thread === null || childThreadId === null || title === null
    ? null
    : currentAgentName(thread, status, childThreadId, title);
}

/** The current name for the heading of an open agent thread, or null to keep its own title. */
export function useAgentThreadName(
  environmentId: EnvironmentId | null,
  thread: Pick<OrchestrationV2ThreadShell, "id" | "title" | "lineage" | "modelSelection"> | null,
): string | null {
  // Asked first, so no other provider's parent thread gets loaded for this.
  const isWorkstreams = useProviderTest(
    isWorkstreamsAtom,
    environmentId,
    thread?.modelSelection.instanceId,
  );
  const parentThreadId =
    thread?.lineage.relationshipToParent === "subagent" ? thread.lineage.parentThreadId : null;
  return useAgentName(
    environmentId !== null && isWorkstreams && parentThreadId !== null
      ? scopeThreadRef(environmentId, parentThreadId)
      : null,
    thread?.id ?? null,
    thread?.title ?? null,
  );
}

export function useWorkstreamDocuments(
  environmentId: EnvironmentId,
  { docsRoot, attention }: Pick<Workstream, "docsRoot" | "attention">,
): ReadonlyArray<WorkstreamDocument> {
  const listed = useEnvironmentQueryData(
    docsRoot === null ? null : documentList({ environmentId, input: { cwd: docsRoot } }),
  );
  return workstreamDocuments(listed?.entries ?? [], attention);
}
