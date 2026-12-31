import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { UserInputAttachments } from "../contracts";

import type { PendingUserInput } from "../../../session-logic";
import { isPiTool, isRecord } from "./pi.logic";

/**
 * Pi's ask_user tool asks T3 one plain dialog at a time. These helpers find the call behind a
 * dialog, show all of its questions as one T3 form, and answer the later dialogs from that form.
 * A dialog that does not match a call exactly keeps T3's own view.
 */

interface AskQuestion {
  readonly question: string;
  readonly context: string | null;
  readonly options: ReadonlyArray<{ readonly title: string; readonly description: string | null }>;
  readonly allowMultiple: boolean;
  readonly allowFreeform: boolean;
}

interface AskCall {
  readonly id: string;
  readonly heading: string | null;
  readonly batch: boolean;
  readonly questions: ReadonlyArray<AskQuestion>;
}

type Attachments = UserInputAttachments[string];

export type AskAnswer =
  | { readonly selected: ReadonlyArray<number> }
  | { readonly text: string; readonly attachments?: Attachments | undefined };

export type HeldAnswers = Readonly<Record<string, ReadonlyArray<AskAnswer | undefined>>>;

type Stage = "select" | "toggle" | "numbered" | "typed" | "text" | "custom";

export interface AskReply {
  readonly value: string;
  readonly attachments?: Attachments | undefined;
}

const CUSTOM_RESPONSE = /^\u270f\ufe0f? Type custom response/u;
const DONE = /^\u2714 Done \(/u;
const CHECKED = "\u2611 ";
const UNCHECKED = "\u2610 ";
const TYPED_SUFFIX = " Options (select one or more):";
const TOGGLE_SUFFIX = " Select one or more, then choose Done.";
// What ask_user sends inside T3. Its hint about custom text may follow.
const NUMBERED_SUFFIX = " Pick one or type option numbers separated by commas (1, 2).";
const OPTION_PREFIX = "pi-option:";
const QUESTION_PREFIX = "pi-question:";

const squash = (value: string) => value.replace(/\s+/g, " ").trim();
const textOf = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;

function askQuestion(value: unknown): AskQuestion | null {
  if (!isRecord(value)) return null;
  const question = textOf(value.question);
  if (question === null) return null;
  const options = (Array.isArray(value.options) ? value.options : []).flatMap((option: unknown) => {
    const title = textOf(isRecord(option) ? option.title : option);
    return title === null
      ? []
      : [{ title, description: isRecord(option) ? textOf(option.description) : null }];
  });
  return {
    question,
    context: textOf(value.context),
    options,
    allowMultiple: value.allowMultiple === true,
    allowFreeform: value.allowFreeform !== false,
  };
}

function askCall(id: string, input: unknown): AskCall | null {
  if (!isRecord(input)) return null;
  const batch = Array.isArray(input.questions) && input.questions.length > 0;
  const questions = (batch ? (input.questions as unknown[]) : [input]).map(askQuestion);
  if (!questions.every((question) => question !== null)) return null;
  return { id, heading: batch ? textOf(input.question) : null, batch, questions };
}

/** T3 puts a text dialog's title in the header, because its question is the placeholder. */
function dialogOf(input: PendingUserInput) {
  const [question] = input.questions;
  if (question === undefined || input.questions.length !== 1) return null;
  const values = question.options.map((option) => option.value ?? option.label);
  const isText = values.length === 1 && values[0] === "";
  return {
    id: question.id,
    title: squash(isText ? question.header : question.question),
    choices: isText ? null : values,
  };
}

type Dialog = NonNullable<ReturnType<typeof dialogOf>>;

const isExtraChoice = (choice: string) => CUSTOM_RESPONSE.test(choice) || DONE.test(choice);
const unmarked = (choice: string) =>
  choice.startsWith(CHECKED) || choice.startsWith(UNCHECKED) ? choice.slice(2) : choice;

function stageOf(call: AskCall, index: number, dialog: Dialog): Stage | null {
  const entry = call.questions[index]!;
  const title = squash(
    [
      call.heading,
      call.batch ? `(${index + 1}/${call.questions.length})` : null,
      entry.question,
      entry.context === null ? null : `Context: ${entry.context}`,
    ]
      .filter((part) => part !== null)
      .join(" "),
  );
  if (dialog.choices === null) {
    if (dialog.title === title) return entry.options.length === 0 ? "text" : "custom";
    return entry.allowMultiple && dialog.title.startsWith(title + TYPED_SUFFIX) ? "typed" : null;
  }
  const stage =
    dialog.title === title
      ? "select"
      : entry.allowMultiple && dialog.title === title + TOGGLE_SUFFIX
        ? "toggle"
        : entry.allowMultiple && dialog.title.startsWith(title + NUMBERED_SUFFIX)
          ? "numbered"
          : null;
  const offered = dialog.choices
    .filter((choice) => !isExtraChoice(choice))
    .map((choice) => (stage === "numbered" ? choice.replace(/^\d+\. /u, "") : unmarked(choice)));
  const matches =
    offered.length === entry.options.length &&
    entry.options.every((option, at) => squash(offered[at]!).startsWith(squash(option.title)));
  return matches ? stage : null;
}

export type AskThread = Pick<ThreadStructure, "turnItems"> & {
  readonly thread: Pick<ThreadStructure["thread"], "id">;
};

function findDialog(projection: Pick<ThreadStructure, "turnItems">, input: PendingUserInput) {
  const dialog = dialogOf(input);
  if (dialog === null) return null;
  for (const item of projection.turnItems) {
    if (!isPiTool(item, "ask_user") || item.status !== "running") continue;
    const call = askCall(item.id, item.input);
    if (call === null) continue;
    for (let index = 0; index < call.questions.length; index += 1) {
      const stage = stageOf(call, index, dialog);
      if (stage !== null) return { call, index, stage, dialog };
    }
  }
  return null;
}

/** The open ask_user calls, for T3 versions that hand out selected parts of a thread. */
export function selectPiAsks(thread: ThreadStructure | null): AskThread | null {
  if (thread === null) return null;
  const turnItems = thread.turnItems.filter(
    (item) => isPiTool(item, "ask_user") && item.status === "running",
  );
  return turnItems.length === 0 ? null : { thread: { id: thread.thread.id }, turnItems };
}

type FoundDialog = NonNullable<ReturnType<typeof findDialog>>;

/** What to send for the open dialog, or null when the answer does not fit it. */
function replyTo({ call, index, stage, dialog }: FoundDialog, answer: AskAnswer): AskReply | null {
  const choices = dialog.choices ?? [];
  if ("text" in answer) {
    if (dialog.choices === null || stage === "numbered") {
      return { value: answer.text, attachments: answer.attachments };
    }
    // The text follows in the dialog this choice opens.
    const custom = choices.find((choice) => CUSTOM_RESPONSE.test(choice));
    return custom === undefined ? null : { value: custom };
  }
  if (stage === "typed") {
    const titles = answer.selected.map((at) => call.questions[index]!.options[at]?.title);
    return { value: titles.join(", ") };
  }
  if (stage === "numbered" && answer.selected.length > 1) {
    return { value: answer.selected.map((at) => at + 1).join(", ") };
  }
  const offered = choices.filter((choice) => !isExtraChoice(choice));
  if (stage === "select" || stage === "numbered") {
    const choice = offered[answer.selected[0] ?? -1];
    return choice === undefined ? null : { value: choice };
  }
  if (stage === "toggle") {
    // Each reply flips one option; the dialog comes back until the marks match.
    const flip = offered.find(
      (choice, at) => choice.startsWith(CHECKED) !== answer.selected.includes(at),
    );
    const next = flip ?? choices.find((choice) => DONE.test(choice));
    return next === undefined ? null : { value: next };
  }
  return null;
}

export type AskView =
  | { readonly kind: "form"; readonly found: FoundDialog; readonly input: PendingUserInput }
  | { readonly kind: "reply"; readonly found: FoundDialog; readonly reply: AskReply };

export function askView(
  projection: Pick<ThreadStructure, "turnItems">,
  input: PendingUserInput,
  held: HeldAnswers,
): AskView | null {
  if (input.responseCapability !== "live") return null;
  const found = findDialog(projection, input);
  if (found === null) return null;
  const { call, index, stage, dialog } = found;
  const answer = held[call.id]?.[index];
  const reply = answer === undefined ? null : replyTo(found, answer);
  if (reply !== null) return { kind: "reply", found, reply };
  // Midway through one question, the open dialog is the only honest thing to show.
  if (stage === "custom" || dialog.choices?.some((choice) => choice.startsWith(CHECKED))) {
    return null;
  }
  const questions = call.questions.slice(index).map((entry, offset) => ({
    id: `${QUESTION_PREFIX}${index + offset}`,
    header: call.heading ?? "Question",
    question: entry.context === null ? entry.question : `${entry.question}\n\n${entry.context}`,
    options: entry.options.map((option, at) => ({
      label: option.title,
      description: option.description ?? option.title,
      value: `${OPTION_PREFIX}${at}`,
    })),
    multiSelect: entry.allowMultiple && entry.options.length > 0,
    allowCustomAnswer: entry.allowFreeform || entry.options.length === 0,
    required: true,
  }));
  return { kind: "form", found, input: { ...input, questions } };
}

/** The form's answers by question position. */
export function formAnswers(
  answers: Readonly<Record<string, unknown>>,
  attachments: ReadonlyMap<string, Attachments>,
): ReadonlyArray<AskAnswer | undefined> {
  const result: Array<AskAnswer | undefined> = [];
  for (const [id, value] of Object.entries(answers)) {
    if (!id.startsWith(QUESTION_PREFIX)) continue;
    const values = Array.isArray(value) ? value.map(String) : [String(value)];
    const isSelection =
      values.length > 0 && values.every((entry) => entry.startsWith(OPTION_PREFIX));
    result[Number(id.slice(QUESTION_PREFIX.length))] = isSelection
      ? {
          selected: values
            .map((entry) => Number(entry.slice(OPTION_PREFIX.length)))
            .toSorted((a, b) => a - b),
        }
      : { text: values.join(", "), attachments: attachments.get(id) };
  }
  return result;
}

export const replyToForm = (
  view: Extract<AskView, { kind: "form" }>,
  answers: ReadonlyArray<AskAnswer | undefined>,
) => {
  const answer = answers[view.found.index];
  return answer === undefined ? null : replyTo(view.found, answer);
};
