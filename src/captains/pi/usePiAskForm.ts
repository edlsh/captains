import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type {
  EnvironmentId,
  RuntimeRequestId,
  ThreadId,
  UserInputAttachments,
} from "@t3tools/contracts";
import { useEffect, useRef } from "react";
import { create } from "zustand";

import { useStableCallback } from "../../../hooks/useStableCallback";
import type { PendingUserInput } from "../../../session-logic";
import {
  type AskReply,
  askView,
  formAnswers,
  type HeldAnswers,
  replyToForm,
} from "./askUser.logic";

// Outside React, so answers survive a thread switch between two dialogs.
const useHeldAnswers = create<HeldAnswers>(() => ({}));

const release = (callId: string) =>
  useHeldAnswers.setState(({ [callId]: _released, ...rest }) => rest, true);

const responseTo = (questionId: string, reply: AskReply) => ({
  answers: { [questionId]: reply.value },
  ...(reply.attachments?.length
    ? { attachmentsByQuestionId: { [questionId]: reply.attachments } }
    : {}),
});

/** Shows a Pi ask_user call as one form, and answers its later dialogs from what was submitted. */
export function usePiAskForm(input: {
  readonly environmentId: EnvironmentId;
  readonly projection: ThreadStructure | null;
  readonly pendingUserInputs: PendingUserInput[];
  readonly respond: (command: {
    environmentId: EnvironmentId;
    input: {
      threadId: ThreadId;
      requestId: RuntimeRequestId;
      answers: Record<string, string>;
      attachmentsByQuestionId?: UserInputAttachments;
    };
  }) => Promise<{ readonly _tag: string }>;
}) {
  const { environmentId, projection, pendingUserInputs } = input;
  const held = useHeldAnswers();
  const replied = useRef(new Set<RuntimeRequestId>());
  const [open, ...later] = pendingUserInputs;
  const view = projection && open ? askView(projection, open, held) : null;

  const sendHeldReply = useStableCallback(async () => {
    if (view?.kind !== "reply" || !projection || !open || replied.current.has(open.requestId))
      return;
    replied.current.add(open.requestId);
    const result = await input.respond({
      environmentId,
      input: {
        threadId: projection.thread.id,
        requestId: open.requestId,
        ...responseTo(view.found.dialog.id, view.reply),
      },
    });
    // The form comes back with the questions Pi still needs.
    if (result._tag === "Failure") release(view.found.call.id);
  });
  const replyingTo = view?.kind === "reply" ? open?.requestId : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Pi opens the next dialog on the server, so no user event can answer it
  useEffect(() => {
    if (replyingTo !== undefined) void sendHeldReply();
  }, [replyingTo, sendHeldReply]);

  const submitPiAskForm = (
    requestId: RuntimeRequestId,
    answers: Readonly<Record<string, unknown>>,
    attachments: ReadonlyMap<string, UserInputAttachments[string]>,
  ) => {
    if (view?.kind !== "form" || requestId !== open?.requestId) return null;
    const submitted = formAnswers(answers, attachments);
    const reply = replyToForm(view, submitted);
    if (reply === null) return null;
    const callId = view.found.call.id;
    // Holding the answers makes this dialog look like one to answer from them.
    replied.current.add(requestId);
    useHeldAnswers.setState({ [callId]: submitted });
    return { response: responseTo(view.found.dialog.id, reply), release: () => release(callId) };
  };

  return {
    pendingUserInputs:
      view === null ? pendingUserInputs : view.kind === "form" ? [view.input, ...later] : later,
    submitPiAskForm,
  };
}
