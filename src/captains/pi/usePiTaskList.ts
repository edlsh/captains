import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import type { EnvironmentId, OrchestrationV2TurnItem } from "../contracts";
import { useState } from "react";

import type { TaskListPlan } from "../../../session-logic";
import { useTurnItemDetail } from "../../../state/queries";
import { latestTodoCall, runIsLive, todoTaskList } from "./pi.logic";

/** The todo list of a Pi thread. T3 sends tool output on request, so the newest one is fetched. */
export function usePiTaskList(
  environmentId: EnvironmentId,
  projection: Pick<ThreadStructure, "runs" | "visibleTurnItems"> | null,
): TaskListPlan | null {
  const call = latestTodoCall(projection);
  const detail = useTurnItemDetail(
    call && {
      environmentId,
      threadId: call.sourceThreadId,
      itemId: call.sourceItemId,
      revision: turnItemDetailRevision(call.item),
    },
  );
  const fetched = detail.data?.item ?? null;
  const [shown, setShown] = useState<OrchestrationV2TurnItem | null>(null);
  // Keeps the previous list up while the next one loads, so the panel does not blink.
  if (fetched !== null && fetched !== shown) setShown(fetched);
  const item = fetched ?? shown;
  if (call === null || item === null || item.threadId !== call.item.threadId) return null;
  return todoTaskList(item, runIsLive(projection));
}
