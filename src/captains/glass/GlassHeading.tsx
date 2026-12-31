import { ChevronRightIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";

const HEADING_CLASS =
  "flex h-7 w-full min-w-0 items-center gap-1.5 rounded-lg px-2.5 text-left text-[13px] font-semibold text-(--glass-ink-3)";

/** A heading in the glass sidebar. With `onClick` it is a button, and with `expanded` it folds. */
export function GlassHeading({
  name,
  count,
  icon,
  expanded,
  leadsWithArrow = false,
  end,
  className,
  onClick,
  ...props
}: {
  readonly name: string;
  readonly count?: number | undefined;
  readonly icon?: ReactNode;
  readonly expanded?: boolean | undefined;
  /** Puts the arrow before the name. Otherwise it follows the count. */
  readonly leadsWithArrow?: boolean;
  /** Shown at the far end. */
  readonly end?: ReactNode;
} & Omit<ComponentProps<"button">, "name">) {
  const arrow =
    expanded === undefined ? null : (
      <ChevronRightIcon
        aria-hidden
        className={cn(
          "size-3.25 shrink-0 transition-transform duration-180 motion-reduce:transition-none",
          expanded && "rotate-90",
        )}
      />
    );
  const content = (
    <>
      {leadsWithArrow ? arrow : null}
      {icon}
      <span className="min-w-0 truncate" dir="auto">
        {name}
      </span>
      {count ? <span className="font-medium tabular-nums">{count}</span> : null}
      {leadsWithArrow ? null : arrow}
      {end ? <span className="ms-auto flex shrink-0 items-center gap-0.5">{end}</span> : null}
    </>
  );
  return onClick ? (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onClick}
      {...props}
      className={cn(
        HEADING_CLASS,
        "cursor-pointer outline-none hover:text-(--glass-ink) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        className,
      )}
    >
      {content}
    </button>
  ) : (
    <div className={cn(HEADING_CLASS, className)}>{content}</div>
  );
}
