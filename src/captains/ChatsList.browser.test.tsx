import appCss from "../../index.css?inline";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  type ClientSettings,
  DEFAULT_CLIENT_SETTINGS,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { beforeEach, expect, it, vi } from "vite-plus/test";
import { create } from "zustand";

import { act, render } from "../../../test/render";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { useProjects, useQuietThreadShells } from "../../state/entities";
import { makeThreadFixture } from "../../test-fixtures";
import type { Project } from "../../types";
import Sidebar from "../Sidebar";
import { SidebarProvider } from "../ui/sidebar";

vi.mock("../../state/entities", { spy: true });
vi.mock("../../hooks/useHandleNewThread", { spy: true });
vi.mock("../../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../sidebar/SidebarChrome", () => ({
  SidebarChromeHeader: () => null,
  SidebarChromeFooter: () => null,
}));

const environmentId = EnvironmentId.make("local");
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
const settled = { settledOverride: "settled", settledAt: "2026-01-02T00:00:00.000Z" } as const;

const useThreads = create<{ threads: ReadonlyArray<EnvironmentThreadShell> }>(() => ({
  threads: [],
}));

beforeEach(() => {
  vi.mocked(useProjects).mockReturnValue([scratch]);
  vi.mocked(useQuietThreadShells).mockImplementation(() => useThreads((state) => state.threads));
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
  const screen = await render(
    <SidebarProvider className="min-h-0! flex-col">
      <Sidebar routeReveal={{ observedKey: null, pendingKey: null }} />
    </SidebarProvider>,
    { container },
  );
  const row = (index: number) =>
    container.querySelector<HTMLElement>(`[data-thread-item="local:chat-${index}"]`)!;
  await expect.poll(() => row(0)).not.toBeNull();
  return {
    row,
    chats: screen.getByRole("button", { name: /^Chats/ }),
    settled: screen.getByRole("button", { name: /^Settled/ }),
    viewport: container.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      style.remove();
      __setClientSettingsForTests(previousSettings);
    },
  };
}
const boxOf = (element: Element) => element.getBoundingClientRect();
const slideOf = (element: Element) =>
  element
    .getAnimations()
    .map((animation) => (animation.effect as KeyframeEffect).getKeyframes()[0]!.transform);

it("rests Chats on Settled, and keeps both in reach when Chats closes", async () => {
  await using sidebar = await openSidebar([
    chat(0),
    chat(1, { hasPendingUserInput: true }),
    chat(2, settled),
  ]);
  const bottom = boxOf(sidebar.viewport).bottom;
  expect(bottom - boxOf(sidebar.settled.element()).bottom).toBeLessThan(16);
  expect(boxOf(sidebar.settled.element()).top - boxOf(sidebar.row(1)).bottom).toBeLessThan(8);

  await sidebar.chats.click();

  await expect.poll(() => sidebar.row(0)).toBeNull();
  await expect.element(sidebar.settled).toBeVisible();
  expect(bottom - boxOf(sidebar.chats.element()).bottom).toBeLessThan(56);
  await expect.element(sidebar.chats.getByRole("img", { name: "Needs you" })).toBeVisible();

  await sidebar.chats.click();
  await expect.poll(() => sidebar.row(0)).not.toBeNull();
});

it("slides only the rows above a chat that settles", async () => {
  await using sidebar = await openSidebar([chat(0), chat(1), chat(2)]);
  const below = boxOf(sidebar.row(2)).top;

  await act(() => useThreads.setState({ threads: [chat(0), chat(1, settled), chat(2)] }));

  expect(slideOf(sidebar.row(2))).toEqual([]);
  expect(boxOf(sidebar.row(2)).top).toBe(below);
  const slide = slideOf(sidebar.row(0));
  expect(slide).toEqual([expect.stringMatching(/^translateY\(-\d/)]);
  // The heading rides on the rows, so it never covers the first one.
  expect(slideOf(sidebar.chats.element().parentElement!)).toEqual(slide);
});

it.each([
  { line: "the title's line", top: ["title", "projectName"], middle: [], shown: false },
  { line: "its own line", top: ["projectName"], middle: ["title"], shown: true },
])('shows "No project" on $line: $shown', async ({ top, middle, shown }) => {
  await using sidebar = await openSidebar([chat(0)], {
    sidebarRowLayout: { top, middle, bottom: [], hidden: [] },
  });
  expect(sidebar.row(0).textContent).toContain("Chat 0");
  expect(sidebar.row(0).textContent?.includes("No project")).toBe(shown);
});
