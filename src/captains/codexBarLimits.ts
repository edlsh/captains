import { isProviderDriverKind, type ProviderDriverKind } from "@t3tools/contracts";
import { collectHttpQuotaSources, type LimitAccount } from "@t3tools/shared/usageLimits";

import { PROVIDER_PRESENTATION } from "../usage/usageProviders";

const nativeColors = new Set<ProviderDriverKind>(
  Object.values(PROVIDER_PRESENTATION).map(({ driverKind }) => driverKind),
);
// The macOS menu uses the system label color for these monochrome progress bars.
const labelColors = new Set([
  "abliteration",
  "elevenlabs",
  "morse",
  "opendesign",
  "soniox",
  "trustedrouter",
  "vercel",
]);

export function codexBarLimits(
  sources: ReturnType<typeof collectHttpQuotaSources>,
  hiddenDrivers: ReadonlySet<ProviderDriverKind> = new Set(),
) {
  const feeds = sources.filter((source) => source.id === "http-codexbar");
  if (!feeds.length) return null;

  const accounts: LimitAccount[] = [];
  const notes: { key: string; name: string; message: string }[] = [];
  for (const source of feeds) {
    for (const row of source.quotaAccounts ?? []) {
      const [provider, , accent] = row.id.split(":");
      const driver = provider === "claude" ? "claudeAgent" : provider;
      if (!isProviderDriverKind(driver) || hiddenDrivers.has(driver)) continue;
      const key = JSON.stringify([source.key, row.id]);
      const [title, ...detail] = row.label.split(" · ");
      const name = feeds.length > 1 ? `${title} · ${source.label}` : (title ?? row.label);
      if (!row.windows.length) {
        notes.push({ key, name, message: detail.join(" · ") });
        continue;
      }
      accounts.push({
        key,
        driver,
        displayName: name,
        sourceLabel: source.label,
        accentColor: nativeColors.has(driver) || labelColors.has(driver) ? undefined : accent,
        environments: [],
        email: undefined,
        plan: undefined,
        redeem: null,
        limits: {
          checkedAt: source.checkedAt,
          windows: row.windows.map((window) => {
            if (window.kind === "weekly") return { ...window, windowDurationMins: 10080 };
            if (window.kind === "session" && /\b(5[- ]?hours?|5h)\b/i.test(window.label)) {
              return { ...window, windowDurationMins: 300 };
            }
            return window;
          }),
        },
      });
    }
  }
  return { accounts, notes };
}
