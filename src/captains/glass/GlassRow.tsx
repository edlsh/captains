import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { CircleAlertIcon, CircleQuestionMarkIcon, HandIcon, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { useThreadVisibleTurnItems } from "../../../state/entities";
import type { Need } from "../captains.logic";
import { Glide } from "./Glide";
import { needReason } from "./needReason";

const NEED_ICONS: Readonly<Record<Need, LucideIcon>> = {
  approval: HandIcon,
  question: CircleQuestionMarkIcon,
  failed: CircleAlertIcon,
};

export function NeedIcon({ need }: { readonly need: Need }) {
  const Icon = NEED_ICONS[need];
  return (
    <Icon
      aria-hidden
      className={cn(
        "mt-0.5 size-4 shrink-0",
        need === "failed" ? "text-(--glass-bad)" : "text-(--glass-lamp)",
      )}
    />
  );
}

/** The thread's own words load only while `isShown`, so a long tray doesn't open every thread. */
export function NeedReason(props: {
  readonly thread: EnvironmentThreadShell;
  readonly need: Need;
  readonly isShown: boolean;
}) {
  const { thread, need } = props;
  const items = useThreadVisibleTurnItems(
    props.isShown && need !== "failed" ? scopeThreadRef(thread.environmentId, thread.id) : null,
  );
  const reason = needReason(thread, need, items);
  return (
    <Glide
      dir={textDirection(reason)}
      testId="tray-reason"
      className={cn("flex-1", need === "failed" && "text-(--glass-bad)")}
    >
      {reason}
    </Glide>
  );
}

/** The surface of a row in the glass sidebar. The tray sets its own colors for the same names. */
export function glassRowClassName(row: {
  readonly isTall?: boolean;
  readonly isActive: boolean;
  readonly isSelected?: boolean;
  readonly isUnread?: boolean;
  readonly isQuiet?: boolean;
  readonly need?: Need | undefined;
}): string {
  return cn(
    "group/sidebar-row relative flex w-full cursor-pointer gap-2.5 rounded-[10px] text-left text-sm outline-none select-none hover:text-(--glass-ink) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset forced-colors:aria-[current]:outline-2 forced-colors:aria-[current]:outline-solid forced-colors:aria-[current]:-outline-offset-2",
    row.isTall ? "items-start px-1.5 pt-[7px] pb-2" : "h-8.5 items-center px-2.5",
    row.need === "failed" && "bg-(--glass-well)",
    row.isActive
      ? "bg-linear-to-b from-(--glass-on) to-(--glass-on) text-(--glass-ink)"
      : row.isSelected
        ? "bg-linear-to-b from-(--glass-hover) to-(--glass-hover) text-(--glass-ink) ring-1 ring-(--glass-ink-3)/50 ring-inset"
        : cn(
            "hover:bg-linear-to-b hover:from-(--glass-hover) hover:to-(--glass-hover)",
            row.isUnread || row.isTall
              ? "text-(--glass-ink)"
              : row.isQuiet
                ? "text-(--glass-ink-3)"
                : "text-(--glass-ink-2)",
          ),
  );
}

export function GlassProject(props: { readonly name: string | null }) {
  return props.name ? (
    <Glide
      dir={textDirection(props.name)}
      testId="row-project"
      className="max-w-2/5 flex-none text-[13px] text-(--glass-ink-3) group-hover/sidebar-row:text-(--glass-ink-2) group-aria-[current]/sidebar-row:text-(--glass-ink-2)"
    >
      {props.name}
    </Glide>
  ) : null;
}

/**
 * The end of a row. The time keeps its place, so names line up from row to row, and what a hover
 * offers lies over that place instead of pushing the title.
 */
export function GlassRowEnd(props: {
  readonly time: ReactNode;
  readonly actions: ReactNode;
  readonly holdsActions?: boolean;
  readonly jumpHint: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <span
      className={cn(
        "relative flex h-6 min-w-7.5 shrink-0 items-center justify-end text-[13px] text-(--glass-ink-3) tabular-nums",
        props.className,
      )}
    >
      <span
        className={cn(
          "flex items-center gap-1 whitespace-nowrap",
          (props.actions || props.jumpHint) &&
            "group-focus-visible/sidebar-row:invisible group-has-[[data-row-actions]:focus-within]/sidebar-row:invisible group-any-hover/sidebar-row:invisible",
          (props.holdsActions || props.jumpHint) && "invisible",
        )}
      >
        {props.time}
      </span>
      {props.actions && !props.jumpHint ? (
        <span
          data-row-actions
          className={cn(
            "pointer-events-none absolute inset-y-0 -right-2 flex opacity-0 focus-within:pointer-events-auto focus-within:opacity-100 group-focus-visible/sidebar-row:pointer-events-auto group-focus-visible/sidebar-row:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100",
            "[&_button]:flex [&_button]:h-full [&_button]:w-5.5 [&_button]:cursor-pointer [&_button]:items-center [&_button]:justify-center [&_button]:rounded-[7px] [&_button]:p-0 [&_button]:text-(--glass-ink-2) [&_button]:outline-none [&_button:hover]:bg-(--glass-hover) [&_button:hover]:text-(--glass-ink) [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-ring [&_svg]:size-3.5",
            props.holdsActions && "pointer-events-auto opacity-100",
          )}
        >
          {props.actions}
        </span>
      ) : null}
      {props.jumpHint ? <span className="absolute right-0">{props.jumpHint}</span> : null}
    </span>
  );
}

/** A row's own words: one line, or in the tray two, the second saying what it waits for. */
export function GlassRowText(props: {
  readonly icon?: ReactNode;
  readonly before?: ReactNode;
  readonly title: ReactNode;
  readonly after?: ReactNode;
  readonly project: string | null;
  readonly reason?: ReactNode;
  readonly end: ReactNode;
}) {
  if (!props.reason)
    return (
      <>
        {props.icon}
        {props.before}
        {props.title}
        {props.after}
        <GlassProject name={props.project} />
        {props.end}
      </>
    );
  return (
    <>
      {props.icon}
      <span className="min-w-0 flex-1">
        <span className="flex h-5 items-center gap-2.5">
          {props.before}
          {props.title}
          {props.after}
          {props.end}
        </span>
        <span className="flex h-4.5 items-center gap-2.5 text-[13px] text-(--glass-ink-3)">
          {props.reason}
          <GlassProject name={props.project} />
        </span>
      </span>
    </>
  );
}
