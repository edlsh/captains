import type { WorkstreamAgent } from "./workstream.logic";

const QUESTION = '[data-chat-composer-top-drawer="true"] [data-pending-user-input-toggle]';

/** Brings the question or approval an agent waits on into view, ready to answer. */
export function showRequest(doc: Document, request: NonNullable<WorkstreamAgent["request"]>) {
  const isQuestion = request.kind === "question";
  const selector = isQuestion
    ? QUESTION
    : request.requestId === null
      ? '[data-v2-item-type="approval_request"]'
      : `[data-approval-request="${CSS.escape(request.requestId)}"]`;
  let framesLeft = 60;
  const reveal = () => {
    const target = doc.querySelector<HTMLElement>(selector);
    if (target === null) {
      // The timeline renders only the rows near the view, and an open approval is near its end.
      const end = doc.querySelector<HTMLElement>('[data-timeline-root="true"]');
      const row = [...doc.querySelectorAll<HTMLElement>("[data-timeline-row-id]")].at(-1) ?? end;
      if (!isQuestion) row?.scrollIntoView({ block: "end" });
      framesLeft -= 1;
      if (framesLeft > 0) doc.defaultView?.requestAnimationFrame(reveal);
      return;
    }
    if (target.dataset.pendingUserInputToggle === "collapsed") target.click();
    target.scrollIntoView({ block: "center" });
    // Not one of its buttons: Enter there would answer.
    if (!isQuestion) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  };
  reveal();
}
