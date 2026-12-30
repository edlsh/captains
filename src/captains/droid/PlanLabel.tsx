import type { ServerProvider } from "@t3tools/contracts/server";

import { Badge } from "../../ui/badge";
import type { ModelSelection } from "../contracts";
import { isWorkstreamsProvider } from "./rows.logic";
import { picksPlan } from "./workstream.logic";

/** T3 carries Plan into new threads, but its closed model button shows only model and effort. */
export function PlanLabel({
  provider,
  selection,
}: {
  readonly provider: Pick<ServerProvider, "driver" | "models">;
  readonly selection: ModelSelection;
}) {
  return picksPlan(selection.options) && isWorkstreamsProvider(provider) ? (
    <Badge variant="info" size="sm">
      Plan
    </Badge>
  ) : null;
}
