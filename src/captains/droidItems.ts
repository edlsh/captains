import type { OrchestrationV2TurnItem } from "./contracts";

// Apart from the rest of the Droid code, which install.sh leaves out where its patches don't fit.
// Pi's views need this part on every version.

/** Pi's view draws scripts by this name, with their code, calls and output. */
export const SCRIPT_TOOL = "codemode";

/** The items `nativeItem` made from a Droid Workstreams tool call. */
export const droidItems = new WeakSet<OrchestrationV2TurnItem>();

export const isDroidScript = (item: OrchestrationV2TurnItem) =>
  item.type === "dynamic_tool" && item.toolName === SCRIPT_TOOL && droidItems.has(item);

/** T3 labels a web search with its query alone, and then finds nothing more to open. */
export function droidRowLabel(item: OrchestrationV2TurnItem | undefined): string | undefined {
  return item?.type === "web_search" && droidItems.has(item)
    ? (item.title ?? undefined)
    : undefined;
}
