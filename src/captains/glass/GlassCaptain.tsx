import { plural, part, useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { RelativeTimeLabel } from "../../sidebar/SidebarThreadRow";
import { ThreadHoverCardTrigger } from "../../ThreadHoverCard";
import { nextRunLabel } from "../CaptainCard";
import { hue, refOf, TARGET_CLASS } from "../CaptainSidebar";
import { activityOf, type Captain, type Need, threadKeyOf } from "../captains.logic";
import { PixelAvatar } from "../PixelAvatar";
import { nextRun, routinesOf } from "../routines";
import { useSidebarOptions } from "../sidebarOptions";
import { DROP } from "../sidebarDrag";
import { LOOK_COLORS } from "../sprites";
import { useGlassSidebar } from "./glassContext";
import { Glide } from "./Glide";
import { GlassProject, GlassRowEnd, glassRowClassName, NeedReason } from "./GlassRow";

/** The few words under a captain: what the user most needs to know about it now. */
function useCaptainNote(captain: Captain) {
  const { captainPresence, presenceOf, routines, now } = useGlassSidebar().parts;
  const presence = captainPresence(captain);
  const running = [captain.thread, ...captain.workers].filter(
    (thread) => presenceOf(thread) === "working",
  ).length;
  const next = nextRun(routinesOf(routines, captain.thread));
  return {
    note:
      presence === "attention"
        ? "needs you"
        : running > 0
          ? `${running} working`
          : presence === "unread"
            ? "new reply"
            : next
              ? nextRunLabel(next, now)
              : "idle",
    noteClassName:
      presence === "attention"
        ? "font-semibold text-(--glass-lamp)"
        : presence === "unread"
          ? "font-semibold text-(--glass-new)"
          : "text-(--glass-ink-3)",
  };
}

/** A captain that stands on the edge of the dock. */
export function DockCaptain({ captain }: { readonly captain: Captain }) {
  const { parts, props } = useGlassSidebar();
  const { options } = useSidebarOptions();
  const { note, noteClassName } = useCaptainNote(captain);
  // The card opens beside the sidebar. Beside the captain, it would cover the next one.
  const [cardOffset, setCardOffset] = useState(4);
  const { thread } = captain;
  const isActive = captain.key === props.routeThreadKey;
  const isSmall = options.captains === "small";
  const jump = props.jumpLabels?.get(captain.key);
  const { dragItem } = parts;
  return (
    <div
      {...parts.crewZone(captain)}
      {...parts.captainDragProps(captain)}
      onPointerEnter={(event) => {
        const mate = event.currentTarget;
        const dock = mate.closest("[data-glass-dock]") ?? mate;
        setCardOffset(dock.getBoundingClientRect().right - mate.getBoundingClientRect().right + 12);
      }}
      style={hue(LOOK_COLORS[captain.look.color])}
      className={cn(
        "relative flex min-w-0 shrink-0 flex-col rounded-xl",
        parts.takesCrew(captain) && TARGET_CLASS,
        dragItem?.kind === "captain" && dragItem.captain.key === captain.key && "opacity-40",
      )}
    >
      {parts.lineBefore("tiles", captain.key) ? (
        <span className="absolute inset-y-1 start-0 w-0.5 rounded-full bg-primary" />
      ) : null}
      <ThreadHoverCardTrigger
        card={parts.card(captain)}
        side="right"
        sideOffset={cardOffset}
        disabled={dragItem !== null}
        render={
          <button
            type="button"
            data-testid="dock-captain"
            aria-current={isActive ? "page" : undefined}
            aria-label={`${thread.title}, ${note}`}
            onClick={() => props.onOpen(refOf(thread))}
            onContextMenu={(event) => void parts.captainMenu(event, captain)}
            className="group/mate flex min-w-0 cursor-pointer flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          />
        }
      >
        <span className="captains-stand">
          <PixelAvatar
            stands
            look={captain.look}
            mood={parts.mood(captain)}
            className={cn(
              "relative z-1 h-auto transition-transform duration-180 group-hover/mate:-translate-y-0.75 motion-reduce:transition-none",
              isSmall ? "w-7.5" : "w-10.5",
            )}
          />
        </span>
        <span
          className={cn(
            "captains-stand-label mt-2 flex max-w-full flex-col items-center rounded-lg px-1.5",
            isActive && "bg-(--glass-on)",
          )}
        >
          <span
            className="max-w-full truncate text-[13px]/4.5 font-semibold text-(--glass-ink)"
            dir="auto"
          >
            {(isSmall ? jump : undefined) ?? thread.title}
          </span>
          {isSmall ? null : (
            <span
              className={cn("max-w-full truncate text-[11px]/3.5 tabular-nums", noteClassName)}
            >
              {jump ?? note}
            </span>
          )}
        </span>
      </ThreadHoverCardTrigger>
    </div>
  );
}

/** A captain among the threads: at the top, in a section, or in a view. */
export function GlassCaptainRow({ captain }: { readonly captain: Captain }) {
  const gt = useGT();
  const { parts, props } = useGlassSidebar();
  const { note, noteClassName } = useCaptainNote(captain);
  const { options } = useSidebarOptions();
  const { thread } = captain;
  const isActive = captain.key === props.routeThreadKey;
  const count = captain.workers.length;
  // Room for the arrow on every row, so the notes line up from captain to captain.
  const anyHasCrew = props.partition.captains.some(({ workers }) => workers.length > 0);
  const isExpanded = count > 0 && props.arranged.showsCrew(captain);
  const hidesCurrent =
    !isExpanded && captain.workers.some((worker) => threadKeyOf(worker) === props.routeThreadKey);
  const crewLabel = gt`${plural({ count }, { one: part`${{ count }} thread`, other: part`${{ count }} threads` })} under ${{ name: thread.title }}`;
  return (
    <div
      {...parts.crewZone(captain)}
      style={hue(LOOK_COLORS[captain.look.color])}
      className={cn("rounded-[10px]", parts.takesCrew(captain) && TARGET_CLASS)}
    >
      <div
        {...parts.captainDragProps(captain)}
        onContextMenu={(event) => void parts.captainMenu(event, captain)}
        className="group/captain-row relative"
      >
        <ThreadHoverCardTrigger
          card={parts.card(captain)}
          disabled={parts.dragItem !== null}
          render={
            <button
              type="button"
              data-glide-host=""
              aria-current={isActive ? "page" : undefined}
              onClick={() => props.onOpen(refOf(thread))}
              className={cn(glassRowClassName({ isActive, isUnread: true }), anyHasCrew && "pe-8")}
            />
          }
        >
          <PixelAvatar
            stands
            look={captain.look}
            mood={parts.mood(captain)}
            className="-mx-px size-4.5"
          />
          <Glide dir={textDirection(thread.title)} className="flex-1 font-semibold">
            {thread.title}
          </Glide>
          <GlassProject name={parts.about(captain)} />
          <span className={cn("shrink-0 text-[13px] tabular-nums", noteClassName)}>
            {props.jumpLabels?.get(captain.key) ?? note}
          </span>
        </ThreadHoverCardTrigger>
        {count > 0 ? (
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={
              hidesCurrent ? gt`${{ label: crewLabel }}, includes current thread` : crewLabel
            }
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => props.arranged.toggleCrew(captain)}
            className={cn(
              "absolute inset-y-1 end-1 flex w-6 cursor-pointer items-center justify-center rounded-[7px] outline-none hover:bg-(--glass-hover) focus-visible:ring-2 focus-visible:ring-ring",
              hidesCurrent ? "text-primary" : "text-(--glass-ink-3) hover:text-(--glass-ink)",
            )}
          >
            <ChevronRightIcon
              aria-hidden
              className={cn(
                "size-3.5 transition-transform motion-reduce:transition-none",
                isExpanded && "rotate-90",
              )}
            />
          </button>
        ) : null}
      </div>
      {isExpanded ? (
        <ul
          aria-label={gt`Threads under ${{ name: thread.title }}`}
          className="flex flex-col gap-px ps-3.5"
        >
          {props.arranged.crewOf(captain).map((worker) => props.renderThread(worker, options.rows))}
        </ul>
      ) : null}
    </div>
  );
}

/** A captain in the tray. It also keeps its place on the dock. */
export function TrayCaptain({ captain, need }: { readonly captain: Captain; readonly need: Need }) {
  const { parts, props } = useGlassSidebar();
  const { thread } = captain;
  const jump = props.jumpLabels?.get(captain.key);
  return (
    <li
      data-needs-you={need}
      className={cn("list-none px-1", need === "failed" && "pt-1")}
      onContextMenu={(event) => void parts.captainMenu(event, captain)}
    >
      <ThreadHoverCardTrigger
        card={parts.card(captain)}
        disabled={parts.dragItem !== null}
        render={
          <button
            type="button"
            data-glide-host=""
            data-testid="tray-captain"
            aria-current={captain.key === props.routeThreadKey ? "page" : undefined}
            onClick={() => props.onOpen(refOf(thread))}
            className={glassRowClassName({
              isTall: true,
              isActive: captain.key === props.routeThreadKey,
              need,
            })}
          />
        }
      >
        <PixelAvatar
          stands
          look={captain.look}
          mood={parts.mood(captain)}
          className="-mx-px mt-px size-4.5"
        />
        <span className="min-w-0 flex-1">
          <span className="flex h-5 items-center gap-2.5">
            <Glide dir={textDirection(thread.title)} className="flex-1 font-semibold">
              {thread.title}
            </Glide>
            <GlassRowEnd
              time={<RelativeTimeLabel timestamp={activityOf(thread)} />}
              actions={null}
              jumpHint={jump ?? null}
              className="h-5"
            />
          </span>
          <span className="flex h-4.5 items-center gap-2.5 text-[13px] text-(--glass-ink-3)">
            <NeedReason thread={thread} need={need} isShown />
            <GlassProject name={props.projectNameOf?.(thread) ?? null} />
          </span>
        </span>
      </ThreadHoverCardTrigger>
    </li>
  );
}

/** The captains on the dock's edge. Past six they keep their size and the row slides. */
export function DockCrew({ tiles }: { readonly tiles: ReadonlyArray<Captain> }) {
  const { parts } = useGlassSidebar();
  const isDraggingCaptain = parts.dragItem?.kind === "captain";
  if (tiles.length === 0 && !isDraggingCaptain) return null;
  const columns = Math.max(4, Math.min(6, tiles.length));
  const slides = tiles.length > 6;
  return (
    <div
      {...{ [DROP.tiles]: "grid" }}
      data-testid="dock-crew"
      style={{
        gridTemplateColumns: slides ? undefined : `repeat(${columns}, minmax(0, 1fr))`,
        gridAutoColumns: slides ? "18%" : undefined,
      }}
      className={cn(
        "captains-crew relative grid px-2",
        slides && "grid-flow-col overflow-x-auto overscroll-x-contain [scrollbar-width:none]",
      )}
    >
      {tiles.map((captain) => (
        <DockCaptain key={captain.key} captain={captain} />
      ))}
      {tiles.length === 0 ? (
        <span
          className={cn(
            "col-span-full mt-10 flex h-10 items-center justify-center rounded-lg border border-dashed text-[13px]",
            parts.target?.kind === "tiles"
              ? "border-primary bg-primary/15 text-(--glass-ink)"
              : "border-(--glass-ink-3)/50 text-(--glass-ink-3)",
          )}
        >
          Stand here
        </span>
      ) : null}
    </div>
  );
}
