import {
  ArrowLeftIcon,
  CalendarDaysIcon,
  ChevronRightIcon,
  EllipsisIcon,
  InboxIcon,
  PlusIcon,
} from "lucide-react";
import {
  type ComponentProps,
  Fragment,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";

import { useClientSettings } from "../../../hooks/useSettings";
import { attachSidebarTree } from "../../../lib/sidebarTree";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../../ui/menu";
import { ScrollArea } from "../../ui/scroll-area";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../../ui/sidebar";
import { cn } from "~/lib/utils";
import { PresenceBadge } from "../CaptainCard";
import {
  type CaptainSidebarProps,
  DropLine,
  dropPill,
  hue,
  newSection,
  openRequest,
  type SectionHeading,
  SidebarSections,
  type SidebarView,
  SidebarViewList,
  TARGET_CLASS,
  useCaptainSidebar,
} from "../CaptainSidebar";
import { type Captain, threadKeyOf, urgentPresence } from "../captains.logic";
import { CustomizePanel, VIEWS } from "../CustomizePanel";
import { PixelAvatar } from "../PixelAvatar";
import { DROP } from "../sidebarDrag";
import { useSidebarOptions } from "../sidebarOptions";
import { DockCrew, GlassCaptainRow, TrayCaptain } from "./GlassCaptain";
import { GlassHeading } from "./GlassHeading";
import { GlassSidebarContext, useGlassSidebar } from "./glassContext";
import { keepOpenRowInView } from "./keepOpenRowInView";
import { NeedsYouEdge } from "./NeedsYouEdge";

const HEADING_BUTTON_CLASS =
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-(--glass-ink-2) outline-none hover:bg-(--glass-hover) hover:text-(--glass-ink) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The sidebar as two sheets of glass: a list, and a dock that never leaves the bottom. */
export function GlassSidebar({
  children,
  ...props
}: CaptainSidebarProps & { readonly children: ReactNode }) {
  const parts = useCaptainSidebar(props);
  return (
    <GlassSidebarContext value={{ parts, props }}>
      <div data-glass-sidebar="" className="flex min-h-0 flex-1 flex-col p-1.5 pe-0">
        {children}
      </div>
      {parts.dialogs}
    </GlassSidebarContext>
  );
}

function GlassScroll({ className, ...props }: ComponentProps<typeof ScrollArea>) {
  return (
    <ScrollArea
      hideScrollbars
      observeContent
      // Rows take the keyboard themselves, as in T3 Code's own list.
      viewportTabIndex={-1}
      className={cn("captains-scroll flex h-auto min-h-0 flex-initial flex-col", className)}
      {...props}
    />
  );
}

/** The upper sheet. It is as tall as what it lists, and scrolls when that is too much. */
export function GlassSheet(props: {
  readonly header: ReactNode;
  readonly contentRef: RefObject<HTMLDivElement | null>;
  /**
   * While a row is dragged the sheet keeps its height, and the list gets `room` to scroll. The room
   * outlasts the drag labels: a list that clamped its scroll would slide away from the pointer.
   */
  readonly held: { readonly height: number; readonly room: number } | null;
  readonly children: ReactNode;
}) {
  const { partition } = useGlassSidebar().props;
  return (
    <div className="captains-glass flex min-h-0 flex-initial flex-col overflow-hidden rounded-[18px]">
      {props.header}
      <div
        ref={keepOpenRowInView}
        className="captains-list relative flex min-h-0 flex-initial flex-col"
      >
        <GlassScroll style={props.held ? { height: props.held.height } : undefined}>
          <div
            ref={props.contentRef}
            {...{ [DROP.list]: "" }}
            data-sidebar="content"
            data-slot="sidebar-content"
            style={props.held ? { minHeight: props.held.height + props.held.room } : undefined}
            className="flex w-full min-w-0 flex-col overflow-x-clip px-2 pt-2 pb-1.5 [overflow-anchor:none]"
          >
            {props.children}
          </div>
        </GlassScroll>
        <NeedsYouEdge
          listRef={props.contentRef}
          trayKey={partition.tray.map(({ thread }) => threadKeyOf(thread)).join()}
        />
      </div>
    </div>
  );
}

function Tray() {
  const { props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const { tray } = props.partition;
  if (tray.length === 0) return null;
  const opensInbox = !options.hiddenViews.includes("inbox");
  return (
    <section aria-label="Needs you" className="captains-lit mb-3.5 rounded-[14px] py-1">
      <GlassHeading
        name="Needs you"
        count={tray.length}
        className="group/heading text-(--glass-lamp)"
        {...(opensInbox
          ? {
              onClick: () => props.onViewChange?.("inbox"),
              end: (
                <span className="flex items-center gap-0.5 font-medium opacity-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100">
                  Inbox
                  <ChevronRightIcon aria-hidden className="size-3.25" />
                </span>
              ),
            }
          : {})}
      />
      <ul ref={attachSidebarTree} className="flex flex-col">
        {tray.map(({ thread, need, captain }) =>
          captain && captain.key === threadKeyOf(thread) ? (
            <TrayCaptain key={captain.key} captain={captain} need={need} />
          ) : (
            props.renderThread(thread, "line", { need })
          ),
        )}
      </ul>
    </section>
  );
}

const captainRow = (captain: Captain) => <GlassCaptainRow captain={captain} />;

/** The captains that aren't on the dock, and the open crews of those that are. */
function ListedCaptains() {
  const { parts, props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const { arranged } = props;
  const { tiles, rows } = arranged;
  const { target, lineBefore } = parts;
  const tilesAreRows = options.captains === "list";
  const openCrews = tilesAreRows ? [] : tiles.filter((tile) => arranged.crewOf(tile).length > 0);
  const takesRows = parts.dragItem?.kind === "captain";
  return (
    <>
      {openCrews.map((captain) => (
        <section
          key={captain.key}
          aria-label={`Threads under ${captain.thread.title}`}
          {...parts.crewZone(captain)}
          className={cn(
            "mb-3.5 rounded-[10px]",
            parts.takesCrew(captain) && [TARGET_CLASS, "[--captain-hue:var(--primary)]"],
          )}
        >
          <GlassHeading
            name={captain.thread.title}
            icon={<PixelAvatar stands look={captain.look} className="size-4" />}
            expanded
            onClick={() => arranged.toggleCrew(captain)}
          />
          <ul className="flex flex-col gap-px">
            {arranged.crewOf(captain).map((worker) => props.renderThread(worker, options.rows))}
          </ul>
        </section>
      ))}
      {tilesAreRows && tiles.length > 0 ? (
        <div {...{ [DROP.tiles]: "rows" }} className="mb-3.5 flex flex-col gap-px">
          {tiles.map((captain) => (
            <Fragment key={captain.key}>
              {lineBefore("tiles", captain.key) ? <DropLine /> : null}
              {captainRow(captain)}
            </Fragment>
          ))}
        </div>
      ) : null}
      {rows.length > 0 || takesRows ? (
        <div {...{ [DROP.top]: "" }} className="mb-3.5 flex flex-col gap-px">
          {rows.map((captain) => (
            <Fragment key={captain.key}>
              {lineBefore("top", captain.key) ? <DropLine /> : null}
              {captainRow(captain)}
            </Fragment>
          ))}
          {rows.length === 0 ? (
            <span className={cn(dropPill(target?.kind === "top"), "justify-center")}>
              Show as a row
            </span>
          ) : lineBefore("top", null) ? (
            <DropLine />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

function SectionTitle({ heading }: { readonly heading: SectionHeading }) {
  const { props } = useGlassSidebar();
  const { collapsed, toggleCollapsed } = props.arranged;
  const isCollapsed = collapsed.includes(heading.key);
  return (
    <div
      className="group/section @container/section relative"
      style={heading.color ? hue(heading.color) : undefined}
      onContextMenu={(event) => heading.onMenu?.(event)}
    >
      <GlassHeading
        name={heading.name}
        icon={
          heading.icon ? (
            <span className={cn("flex", heading.color && "text-(--captain-hue)")}>
              {heading.icon}
            </span>
          ) : null
        }
        {...(isCollapsed ? { expanded: false, end: heading.closed } : { "aria-expanded": true })}
        className={cn(isCollapsed && "group-hover/section:pe-15 group-focus-within/section:pe-15")}
        onClick={() => toggleCollapsed(heading.key)}
      />
      <span className="absolute end-1 top-0.5 flex opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 pointer-coarse:opacity-100">
        {heading.onAdd ? (
          <button
            type="button"
            aria-label={`New thread in ${heading.name}`}
            onClick={heading.onAdd}
            className={HEADING_BUTTON_CLASS}
          >
            <PlusIcon className="size-3.5" />
          </button>
        ) : null}
        {heading.onMenu ? (
          <button
            type="button"
            aria-label={`${heading.name} options`}
            onClick={heading.onMenu}
            className={HEADING_BUTTON_CLASS}
          >
            <EllipsisIcon className="size-4" />
          </button>
        ) : null}
      </span>
    </div>
  );
}

const sectionTitle = (heading: SectionHeading) => <SectionTitle heading={heading} />;

function ChatsHeading() {
  const { parts, props } = useGlassSidebar();
  const { target, dragItem, quietChats, presenceOf } = parts;
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const takesThreads = props.chatDragging || dragItem?.kind === "threads";
  return (
    <div
      {...{ [DROP.chats]: "" }}
      style={hue("var(--primary)")}
      className={cn("group/section relative rounded-lg", target?.kind === "chats" && TARGET_CLASS)}
    >
      <GlassHeading
        name="Chats"
        {...(props.chatsOpen
          ? { "aria-expanded": true }
          : {
              expanded: false,
              count: props.chats.length,
              end: <PresenceBadge presence={urgentPresence(props.chats.map(presenceOf))} />,
            })}
        onClick={props.onToggleChats}
      />
      <span className="absolute end-1 top-0.5 flex">
        {takesThreads ? (
          <span
            {...{ [DROP.newSection]: "" }}
            className={cn(dropPill(target?.kind === "new-section"), "h-6")}
          >
            <PlusIcon className="size-3.5" />
            New section
          </span>
        ) : (
          <Menu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
            <MenuTrigger
              aria-label="Chat options"
              className={cn(
                HEADING_BUTTON_CLASS,
                "opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100",
              )}
            >
              <EllipsisIcon className="size-4" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={props.onNewChat}>New thread</MenuItem>
              <MenuItem onClick={() => newSection([])}>New section…</MenuItem>
              {quietChats.length > 0 ? (
                <>
                  <MenuSeparator />
                  <MenuItem onClick={() => props.onSettle(quietChats)}>
                    {`Settle ${quietChats.length} quiet`}
                  </MenuItem>
                </>
              ) : null}
            </MenuPopup>
          </Menu>
        )}
      </span>
    </div>
  );
}

/** Everything above the rows of Chats, or the view that takes the list's place. */
export function GlassLists() {
  const { parts, props } = useGlassSidebar();
  const { view, onViewChange } = props;
  if (!props.showLists) return null;
  if (view !== null)
    return (
      <>
        <GlassHeading
          name={VIEWS.find(({ value }) => value === view)!.label}
          icon={<ArrowLeftIcon aria-hidden className="size-3.5" />}
          aria-label="Back to the list"
          onClick={() => onViewChange?.(null)}
        />
        <SidebarViewList view={view} parts={parts} props={props} captainRow={captainRow} />
      </>
    );
  return (
    <>
      <Tray />
      <ListedCaptains />
      <SidebarSections
        parts={parts}
        props={props}
        heading={sectionTitle}
        captainRow={captainRow}
        className="mb-3.5 rounded-[10px]"
        rowsRef={attachSidebarTree}
      />
      <ChatsHeading />
    </>
  );
}

/** Working, at the bottom left whatever the list above does. */
function Working() {
  const { props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const { working, visibleWorking, workingOpen, toggleWorking } = props.arranged;
  const showsActiveWork = !options.hiddenViews.includes("active") || props.view === "active";
  return (
    <section aria-label="Working" className="relative px-2 pt-2">
      <div className="group/working flex gap-1">
        {working.length > 0 ? (
          <GlassHeading
            name="Working"
            count={working.length}
            expanded={workingOpen}
            onClick={toggleWorking}
            data-testid="sidebar-working-shelf-toggle"
            className="flex-1 text-(--glass-ink-2)"
          />
        ) : (
          <GlassHeading name="Nothing is working" className="flex-1 font-normal" />
        )}
        {showsActiveWork ? (
          <GlassHeading
            name="Active work"
            aria-pressed={props.view === "active"}
            onClick={() => props.onViewChange?.(props.view === "active" ? null : "active")}
            end={<ChevronRightIcon aria-hidden className="size-3.25" />}
            className="w-auto gap-0.5 font-medium opacity-0 group-hover/working:opacity-100 focus-visible:opacity-100 aria-pressed:opacity-100 pointer-coarse:opacity-100"
          />
        ) : null}
      </div>
      {visibleWorking.length > 0 ? (
        <GlassScroll className="captains-working">
          <ul ref={attachSidebarTree} className="flex flex-col gap-px">
            {visibleWorking.map((thread) =>
              props.renderThread(thread, options.rows, { section: "working" }),
            )}
          </ul>
        </GlassScroll>
      ) : null}
    </section>
  );
}

function FirstCaptain() {
  const { options } = useSidebarOptions();
  return (
    <button
      type="button"
      onClick={() => openRequest({ kind: "captain", captain: null, section: null })}
      className="group/mate relative mx-2 flex cursor-pointer flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <span className="captains-stand">
        <PixelAvatar
          stands
          look={{ name: "hard-hat", color: "violet" }}
          mood={options.motion ? "awake" : undefined}
          className="relative z-1 h-auto w-10.5"
        />
      </span>
      <span className="captains-stand-label mt-2 text-center">
        <span className="block text-[13px]/4.5 font-semibold text-(--glass-ink)">
          Create your first captain
        </span>
        <span className="block text-[13px]/4.5 text-(--glass-ink-3)">
          An agent that owns one job and runs its own threads
        </span>
      </span>
    </button>
  );
}

/** The lower sheet: the captains stand on its edge, over Working and the way to every page. */
export function GlassDock({ children }: { readonly children: ReactNode }) {
  const { parts, props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const hasWorking = useClientSettings((settings) => settings.sidebarWorkingShelfEnabled);
  const { captains } = props.partition;
  const tiles = options.captains === "list" ? [] : props.arranged.tiles;
  const hasCrew =
    captains.length === 0 ||
    tiles.length > 0 ||
    (options.captains !== "list" && parts.dragItem?.kind === "captain");
  return (
    <div data-glass-dock="" className="relative mt-auto flex shrink-0 flex-col pt-2.5">
      <div
        aria-hidden
        className={cn(
          "captains-glass absolute inset-x-0 bottom-0 rounded-[18px]",
          hasCrew ? "top-12.5" : "top-2.5",
        )}
      />
      {captains.length === 0 ? (
        <FirstCaptain />
      ) : options.captains === "list" ? null : (
        <DockCrew tiles={tiles} />
      )}
      {hasWorking ? <Working /> : null}
      {children}
    </div>
  );
}

function ViewButton(props: {
  readonly view: Exclude<SidebarView, null>;
  readonly label: string;
  readonly icon: ReactNode;
}) {
  const { view, onViewChange } = useGlassSidebar().props;
  const isOpen = view === props.view;
  return (
    <SidebarMenuItem className="min-w-0 *:max-w-full">
      <SharedTooltipTrigger
        label={props.label}
        render={
          <SidebarMenuButton
            size="icon"
            aria-label={props.label}
            aria-pressed={isOpen}
            isActive={isOpen}
            onClick={() => onViewChange?.(isOpen ? null : props.view)}
          >
            {props.icon}
          </SidebarMenuButton>
        }
      />
    </SidebarMenuItem>
  );
}

/** The first icons of the footer. Inbox gives way to the tray, whose heading opens it. */
export function DockViews() {
  const { parts, props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const isShown = (view: SidebarView & string) =>
    props.view === view || !options.hiddenViews.includes(view);
  const unread = parts.views.inbox.length;
  return (
    <>
      {isShown("inbox") && (props.partition.tray.length === 0 || props.view === "inbox") ? (
        <ViewButton
          view="inbox"
          label={unread > 0 ? `Inbox, ${unread} new` : "Inbox"}
          icon={<InboxIcon />}
        />
      ) : null}
      {isShown("calendar") ? (
        <ViewButton view="calendar" label="Calendar" icon={<CalendarDaysIcon />} />
      ) : null}
    </>
  );
}

/** Makes a captain or a section, and opens every choice about the sidebar. */
export function DockMenu() {
  const { props } = useGlassSidebar();
  const [isCustomizing, setIsCustomizing] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <SidebarMenuItem className="ms-auto min-w-0 *:max-w-full">
      <Menu>
        <MenuTrigger
          ref={anchor}
          render={<SidebarMenuButton size="icon" aria-label="New captain or section" />}
        >
          <PlusIcon />
        </MenuTrigger>
        <MenuPopup align="end" side="top">
          <MenuItem onClick={() => openRequest({ kind: "captain", captain: null, section: null })}>
            New captain…
          </MenuItem>
          <MenuItem onClick={() => newSection([])}>New section…</MenuItem>
          <MenuSeparator />
          <MenuItem onClick={() => setIsCustomizing(true)}>Customize sidebar…</MenuItem>
        </MenuPopup>
      </Menu>
      <CustomizePanel
        menu={{ isOpen: isCustomizing, onOpenChange: setIsCustomizing, anchor }}
        environments={props.environments}
        excludedEnvironmentIds={props.excludedEnvironmentIds}
        onChangeEnvironmentFilter={props.onChangeEnvironmentFilter}
      />
    </SidebarMenuItem>
  );
}
