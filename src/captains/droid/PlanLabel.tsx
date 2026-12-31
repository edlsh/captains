import type { ServerProvider } from "@t3tools/contracts/server";

import { Badge } from "../../ui/badge";
import type { ModelSelection, ScopedThreadRef } from "../contracts";
import { isWorkstreamsProvider } from "./rows.logic";
import { useShowsPlan } from "./useWorkstream";

interface PlanLabelProps {
  /** Null for a thread not yet started. */
  readonly threadRef: ScopedThreadRef | null;
  readonly selection: ModelSelection;
}

/** T3 carries Plan into new threads, but its closed model button shows only model and effort. */
export function PlanLabel({
  provider,
  ...props
}: PlanLabelProps & { readonly provider: Pick<ServerProvider, "driver" | "models"> }) {
  // Asked first, so no other provider's thread gets read for this.
  return isWorkstreamsProvider(provider) ? <WorkstreamPlanLabel {...props} /> : null;
}

function WorkstreamPlanLabel({ threadRef, selection }: PlanLabelProps) {
  return useShowsPlan(threadRef, selection) ? (
    <Badge variant="info" size="sm">
      Plan
    </Badge>
  ) : null;
}
