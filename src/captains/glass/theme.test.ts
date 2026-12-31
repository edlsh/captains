import { describe, expect, it, vi } from "vite-plus/test";

import indexHtml from "../../../../index.html?raw";
import { getThemeColorsForMode, THEME_APPEARANCE_MODE_STORAGE_KEY } from "../../../themePalette";
import { CAPTAINS_THEME_STORAGE_KEY, NATIVE_GLASS_THEME, NATIVE_GLASS_THEME_ID } from "./theme";

/** Runs the script that paints the page before the app loads. */
function boot(storage: Readonly<Record<string, string>>, prefersDark: boolean) {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)![1]!;
  const dataset: Record<string, string | undefined> = {};
  const variables: Record<string, string> = {};
  let isDark = false;
  const style = {
    backgroundColor: "",
    setProperty: (name: string, value: string) => void (variables[name] = value),
  };
  const classList = {
    add: () => void (isDark = true),
    remove: () => void (isDark = false),
    toggle: (_name: string, force: boolean) => (isDark = force),
  };
  new Function("window", "document", "CSS", script)(
    {
      localStorage: { getItem: (key: string) => storage[key] ?? null },
      matchMedia: () => ({ matches: prefersDark }),
    },
    { documentElement: { dataset, classList, style }, querySelectorAll: () => [] },
    { supports: () => true },
  );
  return { isDark, themeId: dataset.themeId, background: style.backgroundColor, variables };
}

describe("Native glass theme", () => {
  it("is where this frontend starts, and it follows the system", () => {
    for (const prefersDark of [true, false])
      expect(boot({}, prefersDark)).toMatchObject({
        themeId: NATIVE_GLASS_THEME_ID,
        isDark: prefersDark,
      });
  });

  it("leaves the theme picked for T3's own interface alone, and has a choice of its own", () => {
    const picked = { "t3code:theme": "grove" };
    expect(boot(picked, true).themeId).toBe(NATIVE_GLASS_THEME_ID);
    expect(boot({ ...picked, [CAPTAINS_THEME_STORAGE_KEY]: "ocean" }, true).themeId).toBe("ocean");
  });

  it.each(["light", "dark"] as const)("paints the %s page like the app that follows", (mode) => {
    const colors = getThemeColorsForMode(NATIVE_GLASS_THEME, mode)!;
    const page = boot({ [THEME_APPEARANCE_MODE_STORAGE_KEY]: mode }, mode === "light");
    expect(page).toMatchObject({ isDark: mode === "dark", background: colors.chrome });
    expect(page.variables).toMatchObject({
      "--boot-background": colors.canvas,
      "--boot-foreground": colors.text,
      "--boot-accent": colors.accent,
    });
  });
});

it("reads this frontend's own theme choice once the app runs", async () => {
  const storage: Record<string, string> = { "t3code:theme": "grove" };
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => storage[key] ?? null },
    matchMedia: () => ({ matches: true }),
  });
  try {
    const { readThemePreference } = await import("../../../hooks/useTheme");
    expect(readThemePreference()).toBe(NATIVE_GLASS_THEME_ID);
    storage[CAPTAINS_THEME_STORAGE_KEY] = "ocean";
    expect(readThemePreference()).toBe("ocean");
  } finally {
    vi.unstubAllGlobals();
  }
});
