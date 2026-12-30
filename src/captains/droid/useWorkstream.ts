import { useAtomValue } from "@effect/atom-react";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { AuthFilesystemReadScope } from "@t3tools/contracts/auth";
import type { ProjectReadFileResult } from "@t3tools/contracts/project";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../../../connection/runtime";
import type { TaskListPlan } from "../../../session-logic";
import { useThreadStructureValue } from "../../../state/entities";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../../state/environments";
import { useEnvironmentQueryData } from "../../../state/query";
import { useEnvironmentScope } from "../../../state/session";
import type { EnvironmentId, ScopedThreadRef } from "../contracts";
import {
  isWorkstreamsProvider,
  parseStatus,
  selectWorkstreamThread,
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
}

/** What a Droid Workstreams thread shows in its details card; null for any other thread. */
export function useWorkstream(
  environmentId: EnvironmentId,
  ref: ScopedThreadRef | null,
): Workstream | null {
  const candidate = useThreadStructureValue(ref, selectWorkstreamThread);
  const provider = useEnvironmentProvidersIgnoringCheckedAt()
    .get(environmentId)
    ?.find(({ instanceId }) => instanceId === candidate?.instanceId);
  const thread = isWorkstreamsProvider(provider) ? candidate : null;
  const canReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  const status = useAtomValue(
    thread === null || thread.sessionId === null || !canReadFiles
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
  if (thread === null) return null;
  return {
    thread,
    agents: workstreamAgents(thread, status),
    taskList: workstreamTaskList(thread, status),
    docsRoot: status?.docsRoot ?? null,
    attention: status?.attention ?? [],
  };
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
