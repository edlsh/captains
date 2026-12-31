import { observeResize } from "~/lib/observeResize";

const LIST = '[data-slot="scroll-area-viewport"]';
const OPEN_ROW = '[data-drop-list] [aria-current="page"]';

/**
 * The dock takes room from the list when threads start to work, often right after the open thread
 * was scrolled into view. If its row was in view, it stays there. A ref for what holds the list.
 */
export function keepOpenRowInView(holder: HTMLElement | null) {
  const list = holder?.querySelector<HTMLElement>(LIST);
  if (!list) return undefined;
  let height = list.clientHeight;
  return observeResize(list, () => {
    const was = height;
    height = list.clientHeight;
    if (height >= was) return;
    const row = list.querySelector(OPEN_ROW);
    if (!row) return;
    const { top, bottom } = list.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top >= top && box.bottom > bottom && box.bottom <= top + was + 1)
      row.scrollIntoView({ block: "nearest" });
  });
}
