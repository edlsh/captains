import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";

const NEEDS_YOU = "[data-needs-you]";
/** Room left between the row it lands on and the edge of the list. */
const SPARE = 40;

interface Edge {
  readonly way: "up" | "down";
  readonly count: number;
}

/** Counts the rows that need the user and lie past an edge of the list, by their middle. */
function edgeOf(list: HTMLElement): Edge | null {
  const { top, bottom } = list.getBoundingClientRect();
  let above = 0;
  let below = 0;
  for (const row of list.querySelectorAll(NEEDS_YOU)) {
    const box = row.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    if (middle < top) above += 1;
    else if (middle > bottom) below += 1;
  }
  if (below > 0) return { way: "down", count: below };
  return above > 0 ? { way: "up", count: above } : null;
}

/** What needs the user never hides past the end of the list: this counts it and goes there. */
export function NeedsYouEdge(props: {
  readonly listRef: RefObject<HTMLElement | null>;
  /** Changes with the tray, whose rows are what this counts. */
  readonly trayKey: string;
}) {
  const { listRef, trayKey } = props;
  const [edge, setEdge] = useState<Edge | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures rows against the list's scroll position, which only the DOM knows
  useEffect(() => {
    const list = listRef.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!list || trayKey === "") {
      setEdge(null);
      return;
    }
    const measure = () => {
      const next = edgeOf(list);
      setEdge((current) =>
        current?.way === next?.way && current?.count === next?.count ? current : next,
      );
    };
    const stopWatching = observeResize(list, measure);
    list.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      stopWatching();
      list.removeEventListener("scroll", measure);
    };
  }, [listRef, trayKey]);
  if (edge === null) return null;
  const isDown = edge.way === "down";
  const seek = () => {
    const list = listRef.current?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!list) return;
    const box = list.getBoundingClientRect();
    const rows = [...list.querySelectorAll(NEEDS_YOU)].map((row) => row.getBoundingClientRect());
    list.scrollBy({
      top: isDown
        ? Math.max(...rows.map(({ bottom }) => bottom)) - box.bottom + SPARE
        : Math.min(...rows.map(({ top }) => top)) - box.top - SPARE,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  };
  const Icon = isDown ? ChevronDownIcon : ChevronUpIcon;
  return (
    <button
      type="button"
      data-needs-you-edge={edge.way}
      onClick={seek}
      className={cn(
        "captains-lit absolute left-1/2 z-3 flex h-7 -translate-x-1/2 cursor-pointer items-center gap-1.25 rounded-[14px] ps-3.25 pe-2.5 text-[13px] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isDown ? "bottom-2" : "top-1",
      )}
    >
      {`${edge.count} more ${edge.count === 1 ? "needs" : "need"} you`}
      <Icon aria-hidden className="size-3.5 text-(--glass-lamp)" />
    </button>
  );
}
