import { describe, expect, it } from "vite-plus/test";

import {
  type AskAnswer,
  askView,
  formAnswers,
  type HeldAnswers,
  replyToForm,
  selectPiAsks,
} from "./askUser.logic";

const CUSTOM = "\u270f\ufe0f Type custom response...";
const call = {
  question: "Release plan",
  questions: [
    {
      question: "Which channel?",
      context: "Nightly is\nfaster.",
      options: [{ title: "Stable", description: "Weekly" }, { title: "Nightly" }],
    },
    {
      question: "Which platforms?",
      options: [{ title: "Mac, Intel" }, { title: "Windows" }, { title: "Linux" }],
      allowMultiple: true,
    },
    { question: "Anything else?" },
  ],
};
const TITLES = [
  "Release plan\n(1/3) Which channel?\n\nContext:\nNightly is\nfaster.",
  "Release plan\n(2/3) Which platforms?",
  "Release plan\n(3/3) Anything else?",
];

const projection = (input: unknown = call, status = "running") =>
  ({
    turnItems: [
      {
        id: "ask",
        type: "dynamic_tool",
        toolName: "ask_user",
        status,
        input,
        nativeItemRef: { driver: "pi" },
      },
    ],
  }) as never;
// As T3's Pi adapter builds them: a text dialog's title is the header, a select's the question.
const pending = (question: object) =>
  ({
    requestId: "r",
    responseCapability: "live",
    questions: [{ id: "native", ...question }],
  }) as never;
const select = (title: string, choices: string[]) =>
  pending({
    header: "Question",
    question: title,
    options: choices.map((value) => ({ label: value, description: value, value })),
  });
const input = (title: string) =>
  pending({
    header: title,
    question: "Type your answer...",
    options: [{ label: "Submit empty value", description: "x", value: "" }],
  });

const answers: AskAnswer[] = [{ selected: [1] }, { selected: [0, 2] }, { text: "No" }];
const held: HeldAnswers = { ask: answers };
const reply = (dialog: never, from: HeldAnswers = held) => {
  const view = askView(projection(), dialog, from);
  return view?.kind === "reply" ? view.reply.value : view?.kind;
};

describe("ask_user form", () => {
  it("finds the open dialog in the selected parts of a thread", () => {
    const thread = { ...(projection() as object), thread: { id: "t" } } as never;
    const dialog = select(TITLES[0]!, ["Stable", "Nightly", CUSTOM]);
    expect(askView(selectPiAsks(thread)!, dialog, {})?.kind).toBe("form");
    expect(selectPiAsks(projection(call, "completed"))).toBeNull();
  });

  it("shows every question of the call behind the first dialog", () => {
    const view = askView(projection(), select(TITLES[0]!, ["Stable", "Nightly", CUSTOM]), {});
    if (view?.kind !== "form") throw new Error("expected a form");
    expect(
      view.input.questions.map((q) => [q.question, q.multiSelect, q.options.map((o) => o.label)]),
    ).toEqual([
      ["Which channel?\n\nNightly is\nfaster.", false, ["Stable", "Nightly"]],
      ["Which platforms?", true, ["Mac, Intel", "Windows", "Linux"]],
      ["Anything else?", false, []],
    ]);
    const submitted = formAnswers(
      {
        "pi-question:0": "pi-option:1",
        "pi-question:1": ["pi-option:2", "pi-option:0"],
        "pi-question:2": "No",
      },
      new Map(),
    );
    expect(submitted).toEqual([
      { selected: [1] },
      { selected: [0, 2] },
      { text: "No", attachments: undefined },
    ]);
    expect(replyToForm(view, submitted)?.value).toBe("Nightly");
  });

  it("answers the later dialogs from the submitted form", () => {
    expect(reply(input(`${TITLES[1]}\n\nOptions (select one or more):\n1. Mac, Intel`))).toBe(
      "Mac, Intel, Linux",
    );
    expect(reply(input(TITLES[2]!))).toBe("No");
  });

  it("flips toggles one at a time until the marks match, then chooses Done", () => {
    const toggle = (...choices: string[]) =>
      reply(select(`${TITLES[1]}\n\nSelect one or more, then choose Done.`, choices));
    expect(toggle("\u2610 Mac, Intel", "\u2610 Windows", "\u2610 Linux", CUSTOM)).toBe(
      "\u2610 Mac, Intel",
    );
    expect(
      toggle(
        "\u2611 Mac, Intel",
        "\u2611 Windows",
        "\u2610 Linux",
        CUSTOM,
        "\u2714 Done (2 selected)",
      ),
    ).toBe("\u2611 Windows");
    expect(
      toggle(
        "\u2611 Mac, Intel",
        "\u2610 Windows",
        "\u2611 Linux",
        CUSTOM,
        "\u2714 Done (2 selected)",
      ),
    ).toBe("\u2714 Done (2 selected)");
  });

  it("answers a numbered multi-select without asking it again", () => {
    const numbered = select(
      `${TITLES[1]}\n\nPick one or type option numbers separated by commas (1, 2). Add custom text with + or type your own answer.`,
      ["1. Mac, Intel", "2. Windows \u2014 x64", "3. Linux"],
    );
    expect(reply(numbered)).toBe("1, 3");
    expect(reply(numbered, { ask: [undefined, { selected: [1] }] })).toBe("2. Windows \u2014 x64");
    expect(reply(numbered, { ask: [undefined, { text: "Only BSD" }] })).toBe("Only BSD");
    expect(reply(numbered, {})).toBe("form");
  });

  it("sends typed text through the custom response dialog", () => {
    const typed: HeldAnswers = { ask: [{ text: "Beta" }] };
    expect(reply(select(TITLES[0]!, ["Stable \u2014 Weekly", "Nightly", CUSTOM]), typed)).toBe(
      CUSTOM,
    );
    expect(reply(input(TITLES[0]!), typed)).toBe("Beta");
  });

  it("continues with the unanswered questions when nothing is held", () => {
    const view = askView(projection(), input(TITLES[2]!), {});
    expect(view?.kind === "form" && view.input.questions.map((q) => q.id)).toEqual([
      "pi-question:2",
    ]);
  });

  it("keeps T3's view for anything that is not exactly this call", () => {
    const options = ["Stable", "Nightly", CUSTOM];
    expect(askView(projection(), select("Another question", options), held)).toBeNull();
    expect(askView(projection(), select(TITLES[0]!, ["Stable", "Beta", CUSTOM]), held)).toBeNull();
    expect(askView(projection(call, "completed"), select(TITLES[0]!, options), held)).toBeNull();
    expect(
      askView(
        projection({ summary: "cut by T3", truncated: true }),
        select(TITLES[0]!, options),
        held,
      ),
    ).toBeNull();
    // The optional comment after a choice is not part of the form.
    expect(
      askView(projection(), input(`${TITLES[0]}\n\nSelected option:\n- Nightly`), held),
    ).toBeNull();
  });
});
