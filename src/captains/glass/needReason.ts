import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { type Need, previewText } from "../captains.logic";
import type { OrchestrationV2ProjectedTurnItem } from "../contracts";

const APPROVAL_WORDS: Readonly<Record<string, string>> = {
  command: "Wants to run a command",
  "file-read": "Wants to read a file",
  "file-change": "Wants to change a file",
};

/** What a thread waits for or what went wrong, in one line. `items` is empty until it loads. */
export function needReason(
  thread: EnvironmentThreadShell,
  need: Need,
  items: ReadonlyArray<OrchestrationV2ProjectedTurnItem>,
): string {
  const requestId = thread.source?.pendingRuntimeRequest?.id;
  const isAsked = (id: string) => requestId === undefined || id === requestId;
  if (need === "question") {
    const asked = items.findLast(
      ({ item }) => item.type === "user_input_request" && isAsked(item.requestId),
    )?.item;
    const question = asked?.type === "user_input_request" ? asked.questions[0]?.question : null;
    if (question) return previewText(question);
    return (thread.pendingGuestMessageCount ?? 0) > 0 && !thread.hasPendingUserInput
      ? "A guest sent a message"
      : "Asks you a question";
  }
  if (need === "approval") {
    const asked = items.findLast(
      ({ item }) => item.type === "approval_request" && isAsked(item.requestId),
    )?.item;
    if (asked?.type !== "approval_request") return "Waits for your approval";
    return (
      previewText(asked.prompt ?? "") ||
      (APPROVAL_WORDS[asked.requestKind] ?? "Waits for your approval")
    );
  }
  const { runtime } = thread;
  if (runtime?.lastErrorClass === "usage_limit") return "Reached its usage limit";
  return previewText(runtime?.lastError ?? "") || "Stopped on an error";
}
