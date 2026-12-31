import { RegistryContext } from "@effect/atom-react";
import appCss from "../../index.css?inline";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  type ClientSettings,
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  ThreadId,
} from "./contracts";
import { Atom, AtomRegistry } from "effect/reactivity";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { create } from "zustand";

import { act, render } from "../../../test/render";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import * as entities from "../../state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../../state/environments";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { makeThreadFixture } from "../../test-fixtures";
import type { Project } from "../../types";
import Sidebar, { sidebarProviderEntriesAtom } from "../Sidebar";
import { SidebarProvider } from "../ui/sidebar";
import { isGlassLayout } from "./glassLayout";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/environments", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../hooks/useHandleNewThread", { spy: true });
vi.mock("../../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

const settleThread = vi.hoisted(() => vi.fn(async (_ref: unknown) => ({ _tag: "Success" })));
vi.mock(import("../../hooks/useThreadActions"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useThreadActions: () => ({ ...actual.useThreadActions(), settleThread }) as never,
  };
});

vi.mock(import("../chat/ProviderInstanceIcon"), async (original) => ({
  ...(await original()),
  ProviderInstanceIcon: ((props: { driverKind: string }) => (
    <i data-agent={props.driverKind} />
  )) as never,
}));

const environmentId = EnvironmentId.make("local");
const otherEnvironmentId = EnvironmentId.make("laptop");
const scratch: Project = {
  id: ProjectId.make("scratch"),
  environmentId,
  title: "No project",
  isScratch: true,
  workspaceRoot: "/scratch",
  repositoryIdentity: null,
  defaultModelSelection: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  scripts: [],
};
const chat = (index: number, overrides: Partial<EnvironmentThreadShell> = {}) => ({
  ...makeThreadFixture({
    environmentId,
    projectId: scratch.id,
    id: ThreadId.make(`chat-${index}`),
    title: `Chat ${index}`,
  }),
  activeOrderKey: `${"abcdef"[index]}a`,
  ...overrides,
});
const working: Partial<EnvironmentThreadShell> = {
  runtime: { ...makeThreadFixture({}).runtime!, status: "running" },
};
const on = (agent: string): Partial<EnvironmentThreadShell> => ({
  modelSelection: { instanceId: ProviderInstanceId.make(agent), model: "any" },
  runtime: null,
});
const agents = new Map(
  ["codex", "pi"].map((agent) => [
    agent,
    {
      instanceId: ProviderInstanceId.make(agent),
      driverKind: ProviderDriverKind.make(agent),
      displayName: agent,
      enabled: true,
      models: [],
    },
  ]),
);
const inGrowth = { group: { id: "growth", name: "Growth" } } as const;
const settled = { settledOverride: "settled", settledAt: "2026-01-02T00:00:00.000Z" } as const;

const useThreads = create<{ threads: ReadonlyArray<EnvironmentThreadShell> }>(() => ({
  threads: [],
}));

beforeEach(() => {
  // What an earlier test opened or closed is saved.
  localStorage.clear();
  settleThread.mockClear();
  vi.mocked(entities.useProjects).mockReturnValue([scratch]);
  // A row can only be dragged on a connected machine that this app may change.
  vi.mocked(useEnvironmentScope).mockReturnValue(true);
  vi.mocked(readEnvironmentScope).mockReturnValue(true);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([environmentId]);
  vi.mocked(entities.useServerConfigs).mockReturnValue(
    new Map([
      [environmentId, { environment: { capabilities: {} } } as unknown as EnvironmentServerConfig],
    ]),
  );
  // Later T3 Code versions ask for the ids alone.
  const configIds: unknown = Reflect.get(entities, "useServerConfigEnvironmentIds");
  if (vi.isMockFunction(configIds)) configIds.mockReturnValue(new Set([environmentId]));
  vi.mocked(entities.useQuietThreadShells).mockImplementation(() =>
    useThreads((state) => state.threads),
  );
  vi.mocked(useThreadRouteTarget).mockReturnValue({
    kind: "server",
    threadRef: scopeThreadRef(environmentId, ThreadId.make("chat-0")),
  });
  vi.mocked(useHandleNewThread).mockReturnValue({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: null,
    defaultProjectFallbackReady: true,
    handleNewThread: vi.fn(),
    routeDraftId: null,
    routeThreadRef: null,
  });
});

/** A sidebar with room to spare under its rows. */
async function openSidebar(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  settings: Partial<ClientSettings> = {},
) {
  const previousSettings = getClientSettings();
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, ...settings });
  useThreads.setState({ threads });
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  const container = document.createElement("div");
  container.style.cssText = "display: flex; width: 300px; height: 800px";
  const registry = AtomRegistry.make({
    initialValues: [
      Atom.initialValue(sidebarProviderEntriesAtom, new Map([[environmentId, agents]])),
    ],
  });
  registry.mount(sidebarProviderEntriesAtom);
  const screen = await render(
    <RegistryContext value={registry}>
      <SidebarProvider className="min-h-0! flex-col">
        <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
      </SidebarProvider>
    </RegistryContext>,
    { container },
  );
  const row = (index: number) =>
    container.querySelector<HTMLElement>(`[data-thread-item="local:chat-${index}"]`)!;
  await expect.poll(() => row(0)).not.toBeNull();
  return {
    row,
    screen,
    chats: screen.getByRole("button", { name: /^Chats/ }),
    working: screen.getByRole("button", { name: /^Working/ }),
    settled: screen.getByRole("button", { name: /^Settled/ }),
    section: screen.getByRole("button", { name: "Growth", exact: true }),
    viewport: container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      registry.dispose();
      style.remove();
      __setClientSettingsForTests(previousSettings);
    },
  };
}
/** The glass sidebar starts on one-line rows, which leave out what these tests look for. */
const useFullRows = () =>
  localStorage.setItem("t3code:captains:glass-rows:v1", JSON.stringify("full"));
const boxOf = (element: Element) => element.getBoundingClientRect();
const slideOf = (element: Element) =>
  element
    .getAnimations()
    .map((animation) => (animation.effect as KeyframeEffect).getKeyframes()[0]!.transform);

it.skipIf(isGlassLayout)(
  "keeps Chats under the captains, and rests Working on Settled at the bottom",
  async () => {
    await using sidebar = await openSidebar([
      chat(0),
      chat(1, { hasPendingUserInput: true }),
      chat(2, working),
      chat(3, settled),
    ]);
    const shelves = () =>
      [sidebar.working, sidebar.settled].map((button) => boxOf(button.element()).top);
    const [workingTop, settledTop] = shelves();
    expect(boxOf(sidebar.viewport).bottom - boxOf(sidebar.settled.element()).bottom).toBeLessThan(
      16,
    );
    expect(settledTop! - boxOf(sidebar.row(2)).bottom).toBeLessThan(8);
    expect(boxOf(sidebar.row(0)).top - boxOf(sidebar.chats.element()).bottom).toBeLessThan(8);
    expect(workingTop! - boxOf(sidebar.row(1)).bottom).toBeGreaterThan(100);

    await sidebar.chats.click();

    await expect.poll(() => sidebar.row(0)).toBeNull();
    expect(shelves()).toEqual([workingTop, settledTop]);
    await expect.element(sidebar.chats.getByRole("img", { name: "Needs you" })).toBeVisible();

    await sidebar.chats.click();
    await expect.poll(() => sidebar.row(0)).not.toBeNull();
  },
);

it.skipIf(isGlassLayout)(
  "holds the bottom shelves still while the lists above them change size",
  async () => {
    const start = [
      chat(0),
      chat(1),
      chat(2, inGrowth),
      chat(3, inGrowth),
      chat(4, working),
      // From 0.1.18, an empty Settled is plain text.
      chat(5, settled),
    ];
    await using sidebar = await openSidebar(start);
    const settledRow = sidebar.settled.element().closest("li")!;
    const settledTop = boxOf(settledRow).top;

    // The section loses a row in the same update that gives Working one.
    const started = start.with(3, chat(3, { ...inGrowth, ...working }));
    await act(() => useThreads.setState({ threads: started }));
    expect(slideOf(settledRow)).toEqual([]);
    expect(slideOf(sidebar.row(0))).toEqual([]);

    // Closing a section changes no row in the list, so nothing tells it that the room above grew.
    await sidebar.section.click();
    await expect.poll(() => sidebar.row(2)).toBeNull();
    await act(() => useThreads.setState({ threads: started.with(1, chat(1, settled)) }));
    expect(slideOf(settledRow)).toEqual([]);
    expect(boxOf(settledRow).top).toBe(settledTop);
  },
);

it("takes a working thread out of its section only over Chats", async () => {
  await using sidebar = await openSidebar([chat(0), chat(1, { ...inGrowth, ...working })]);
  const row = sidebar.row(1);
  const { left, top } = boxOf(row);
  const at = (type: string, x: number, y: number) =>
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      isPrimary: true,
      pointerId: 1,
      button: type === "pointermove" ? -1 : 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    });
  const hint = () => document.body.querySelector(".captain-ghost")?.textContent ?? null;
  const moveTo = (y: number) => act(() => document.dispatchEvent(at("pointermove", left + 40, y)));

  await act(() =>
    row
      .querySelector("[data-testid^=sidebar-row-]")!
      .dispatchEvent(at("pointerdown", left + 40, top + 8)),
  );
  await moveTo(top + 20);
  await moveTo(top + 24);
  expect(hint() ?? "").not.toContain("Back to Chats");
  // The glass list ends right under its last row.
  const chatsAt = boxOf(sidebar.row(0)).bottom + (isGlassLayout ? -8 : 20);
  await moveTo(chatsAt);
  await expect.poll(hint).toContain("Back to Chats");
  await act(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await act(() => document.dispatchEvent(at("pointercancel", left + 40, chatsAt)));
});

it.each([
  { line: "the title's line", top: ["title", "projectName"], middle: [], shown: false },
  { line: "its own line", top: ["projectName"], middle: ["title"], shown: true },
])('shows "No project" on $line: $shown', async ({ top, middle, shown }) => {
  useFullRows();
  await using sidebar = await openSidebar([chat(0)], {
    sidebarRowLayout: { top, middle, bottom: [], hidden: [] },
  });
  expect(sidebar.row(0).textContent).toContain("Chat 0");
  expect(sidebar.row(0).textContent?.includes("No project")).toBe(shown);
});

it("shows each row's agent only while the rows on screen differ", async () => {
  useFullRows();
  const handedOff = { providerInstanceHistory: [ProviderInstanceId.make("codex")] };
  const start = [
    chat(0, on("pi")),
    chat(1, { ...on("pi"), ...handedOff }),
    chat(2, { ...on("pi"), ...inGrowth }),
  ];
  await using sidebar = await openSidebar(start);
  const agentsOn = (index: number) =>
    [...sidebar.row(index).querySelectorAll("[data-agent]")].map((icon) =>
      icon.getAttribute("data-agent"),
    );
  expect([0, 1, 2].map(agentsOn)).toEqual([[], [], []]);

  await act(() =>
    useThreads.setState({ threads: start.with(2, chat(2, { ...on("codex"), ...inGrowth })) }),
  );
  expect([0, 1, 2].map(agentsOn)).toEqual([["pi"], ["codex", "pi"], ["codex"]]);

  // Codex is only in Growth, so closing it leaves rows that are all on Pi.
  await sidebar.section.click();
  await expect.poll(() => sidebar.row(2)).toBeNull();
  expect([0, 1].map(agentsOn)).toEqual([[], []]);
});

it("settles the quiet chats together, and leaves pinned ones", async () => {
  await using sidebar = await openSidebar([
    chat(0),
    chat(1),
    chat(2, { hasPendingUserInput: true }),
    chat(3, { pinnedAt: "2026-01-02T00:00:00.000Z" }),
    chat(4, inGrowth),
  ]);
  await sidebar.screen.getByRole("button", { name: "Chat options" }).click();
  await sidebar.screen.getByRole("menuitem", { name: "Settle 2 quiet" }).click();
  expect(settleThread.mock.calls.map(([ref]) => ref)).toEqual(
    ["chat-0", "chat-1"].map((id) => scopeThreadRef(environmentId, ThreadId.make(id))),
  );
});

const captain = (index: number, name: string, overrides: Partial<EnvironmentThreadShell> = {}) =>
  chat(index, { title: name, group: { id: `captain-chat-${index}`, name }, ...overrides });

it("names the captains' machines only when they differ, and lines up their times", async () => {
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId, label: "Studio" },
    { environmentId: otherEnvironmentId, label: "Laptop" },
  ]);
  const led = { group: { id: "captain-chat-1", name: "Sharky" } };
  const start = [chat(0), captain(1, "Sharky"), captain(2, "Otto"), chat(3, led), chat(4, led)];
  await using sidebar = await openSidebar(start);
  const row = (name: string) =>
    sidebar.screen.getByRole("button", { name: new RegExp(`^${name}`) }).element();
  const timeOf = (name: string) => row(name).querySelector("time, .tabular-nums")!;
  const timeEnd = (name: string) => boxOf(timeOf(name)).right;
  expect(row("Sharky").textContent).not.toContain("Studio");
  expect(row("Otto").textContent).not.toMatch(/Studio|Captain/);
  expect(timeEnd("Sharky")).toBe(timeEnd("Otto"));

  // The crew's button must not cover the name or the time.
  const crew = boxOf(
    sidebar.screen.getByRole("button", { name: "2 threads under Sharky" }).element(),
  );
  if (isGlassLayout) expect(crew.left).toBeGreaterThanOrEqual(timeEnd("Sharky"));
  else expect(crew.top).toBeGreaterThanOrEqual(boxOf(timeOf("Sharky")).bottom - 4);

  await act(() =>
    useThreads.setState({
      threads: start.with(2, { ...captain(2, "Otto"), environmentId: otherEnvironmentId }),
    }),
  );
  await expect.poll(() => row("Sharky").textContent).toContain("Studio");
  expect(row("Otto").textContent).toContain("Laptop");
});

describe.runIf(isGlassLayout)("glass sidebar", () => {
  it("keeps Working pinned at the bottom while the list above scrolls and closes", async () => {
    const chats = Array.from({ length: 40 }, (_, index) =>
      chat(0, { id: ThreadId.make(`chat-${index}`), title: `Chat ${index}` }),
    );
    const busy = chat(1, { id: ThreadId.make("busy"), title: "Busy", ...working });
    await using sidebar = await openSidebar([...chats, busy]);
    const top = () => boxOf(sidebar.working.element()).top;
    const start = top();
    expect(sidebar.viewport.scrollHeight).toBeGreaterThan(sidebar.viewport.clientHeight);
    expect(start).toBeGreaterThan(boxOf(sidebar.viewport).bottom);

    sidebar.viewport.scrollTop = sidebar.viewport.scrollHeight;
    await expect.poll(() => sidebar.viewport.scrollTop).toBeGreaterThan(0);
    expect(top()).toBe(start);

    sidebar.viewport.scrollTop = 0;
    await sidebar.chats.click();
    await expect.poll(() => sidebar.row(0)).toBeNull();
    expect(top()).toBe(start);
  });

  it("keeps the open thread in view when Working grows, unless you scrolled away from it", async () => {
    const chats = Array.from({ length: 40 }, (_, index) =>
      chat(1 + Math.sign(index - 20), {
        id: ThreadId.make(`chat-${index}`),
        title: `Chat ${index}`,
      }),
    );
    const busy = ["a", "b", "c", "d"].map((name) =>
      chat(1, { id: ThreadId.make(name), title: name, ...working }),
    );
    vi.mocked(useThreadRouteTarget).mockReturnValue({
      kind: "server",
      threadRef: scopeThreadRef(environmentId, ThreadId.make("chat-20")),
    });
    await using sidebar = await openSidebar(chats);
    const { viewport } = sidebar;
    const roomBelow = () => boxOf(viewport).bottom - boxOf(sidebar.row(20)).bottom;
    await expect.poll(roomBelow).toBeGreaterThanOrEqual(0);
    const tall = viewport.clientHeight;

    await act(() => useThreads.setState({ threads: [...chats, ...busy] }));
    await expect.poll(() => viewport.clientHeight).toBeLessThan(tall);
    await expect.poll(roomBelow).toBeGreaterThanOrEqual(0);

    await act(() => useThreads.setState({ threads: chats }));
    await expect.poll(() => viewport.clientHeight).toBe(tall);
    viewport.scrollTop = 0;
    await act(() => useThreads.setState({ threads: [...chats, ...busy] }));
    await expect.poll(() => viewport.clientHeight).toBeLessThan(tall);
    expect(viewport.scrollTop).toBe(0);
  });

  it("moves a thread that needs you to the tray, and back once it doesn't", async () => {
    const start = [chat(0), chat(1, inGrowth)];
    await using sidebar = await openSidebar(start);
    const tray = sidebar.screen.getByRole("region", { name: "Needs you" });
    await expect.element(tray).not.toBeInTheDocument();

    const asked = chat(1, { ...inGrowth, hasPendingUserInput: true });
    await act(() => useThreads.setState({ threads: start.with(1, asked) }));
    await expect.element(tray).toBeVisible();
    expect(tray.element().contains(sidebar.row(1))).toBe(true);
    expect(document.querySelectorAll('[data-thread-item="local:chat-1"]')).toHaveLength(1);
    await expect.element(sidebar.section).toBeVisible();

    await act(() => useThreads.setState({ threads: start }));
    await expect.element(tray).not.toBeInTheDocument();
    expect(sidebar.row(1)).not.toBeNull();
  });
});
