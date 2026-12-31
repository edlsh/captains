import { createContext, use } from "react";

import type { CaptainSidebarParts, CaptainSidebarProps } from "../CaptainSidebar";

export const GlassSidebarContext = createContext<{
  readonly parts: CaptainSidebarParts;
  readonly props: CaptainSidebarProps;
} | null>(null);

export function useGlassSidebar() {
  const context = use(GlassSidebarContext);
  if (context === null) throw new Error("useGlassSidebar needs a GlassSidebar around it");
  return context;
}
