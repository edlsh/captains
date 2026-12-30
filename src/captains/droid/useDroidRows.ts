import { useAtomValue } from "@effect/atom-react";
import type { CommandOutputView } from "@t3tools/client-runtime/state/command-output";
import type { TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import { useThreadModelSelection } from "../../../state/entities";
import { orchestrationEnvironment } from "../../../state/orchestration";
import { providersIgnoringCheckedAtAtom } from "../../../state/server";
import { environmentThreadDetails } from "../../../state/threads";
import type { TurnItemSource } from "../../chat/timelineRowContext";
import type {
  EnvironmentId,
  OrchestrationV2ProjectedTurnItem,
  ScopedThreadRef,
  ThreadId,
} from "../contracts";
import { commandOutputView, isWorkstreamsProvider, nativeItem, nativeRows } from "./rows.logic";

const NO_PROVIDERS_ATOM = Atom.make<ReadonlyArray<ServerProvider>>([]);

type DetailAtom = ReturnType<TurnItemSource["detail"]>;
const details = new WeakMap<DetailAtom, DetailAtom>();

/** One atom per T3 atom, because a new atom would load the item again on every render. */
function nativeDetail(detail: DetailAtom): DetailAtom {
  let native = details.get(detail);
  if (native === undefined) {
    native = Atom.map(detail, (result) =>
      AsyncResult.map(result, ({ item }) => ({ item: item && nativeItem(item) })),
    );
    details.set(detail, native);
  }
  return native;
}

const commandOutputAtom = Atom.family((key: string) => {
  const [environmentId, threadId, itemId] = JSON.parse(key) as [
    EnvironmentId,
    ThreadId,
    TurnItemId,
  ];
  const itemAtom = Atom.map(
    environmentThreadDetails.visibleTurnItemsAtom({ environmentId, threadId }),
    (rows) => rows.find((row) => row.sourceItemId === itemId)?.item ?? null,
  );
  return Atom.make((get): AsyncResult.AsyncResult<CommandOutputView, unknown> => {
    const item = get(itemAtom);
    if (item?.type === "command_execution") {
      return get(
        orchestrationEnvironment.v2.commandOutput({ environmentId, input: { threadId, itemId } }),
      );
    }
    // The server streams output only for its own command items. A running worker's item is
    // updated as its output grows, so each update is loaded in place of the last.
    const revision = item === null ? "live" : DateTime.formatIso(item.updatedAt);
    const result = get(
      orchestrationEnvironment.turnItem({ environmentId, input: { threadId, itemId, revision } }),
    );
    const shown = Option.getOrNull(get.self<AsyncResult.AsyncResult<CommandOutputView, unknown>>());
    if (shown !== null && AsyncResult.isInitial(result)) return shown;
    const running = item !== null && (item.status === "running" || item.status === "pending");
    return AsyncResult.map(result, (loaded) => commandOutputView(loaded.item, running));
  });
});

const itemSource = Atom.family((environmentId: EnvironmentId): TurnItemSource => ({
  detail: (input) => nativeDetail(orchestrationEnvironment.turnItem({ environmentId, input })),
  commandOutput: ({ threadId, itemId }) =>
    commandOutputAtom(JSON.stringify([environmentId, threadId, itemId])),
}));

/** Where a Droid Workstreams thread's rows load their details, or undefined for other threads. */
export function useDroidItemSource(ref: ScopedThreadRef | null): TurnItemSource | undefined {
  const instanceId = useThreadModelSelection(ref)?.instanceId;
  const providers = useAtomValue(
    ref === null ? NO_PROVIDERS_ATOM : providersIgnoringCheckedAtAtom(ref.environmentId),
  );
  const provider = providers.find((candidate) => candidate.instanceId === instanceId);
  return ref !== null && isWorkstreamsProvider(provider)
    ? itemSource(ref.environmentId)
    : undefined;
}

/** A thread's rows and their details, with Droid Workstreams' tool calls as T3's own items. */
export function useDroidRows(
  ref: ScopedThreadRef | null,
  rows: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
) {
  const turnItemSource = useDroidItemSource(ref);
  return turnItemSource === undefined
    ? { rows, source: {} }
    : { rows: nativeRows(rows), source: { turnItemSource } };
}
