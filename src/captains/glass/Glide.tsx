import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { listenForGlides } from "./slidingText";

/** One line of text that slides to show the rest while its `data-glide-host` is hovered or focused. */
export function Glide(props: {
  children: ReactNode;
  className?: string | undefined;
  dir?: "ltr" | "rtl" | undefined;
  testId?: string | undefined;
}) {
  return (
    <span
      ref={listenForGlides}
      data-glide
      data-testid={props.testId}
      dir={props.dir}
      className={cn("captains-glide block min-w-0", props.className)}
    >
      {props.children}
    </span>
  );
}
