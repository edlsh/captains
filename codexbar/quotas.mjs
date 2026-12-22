// Dashboard slot names aren't always durations. Grok, for example, reports a weekly "session".
function kindFor(slot, label) {
  const text = slot + " " + label;
  if (/\b(weekly|7[- ]?days?|7d)\b/i.test(text)) return "weekly";
  if (/\bmonthly\b/i.test(text)) return "monthly";
  if (/\b(5[- ]?hours?|5h)\b/i.test(text)) return "session";
  return slot === "session" && !/credits|balance|budget/i.test(label) ? "session" : "other";
}

function title(value, fallback) {
  return typeof value === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._+()/·-]{0,59}$/u.test(value)
    ? value.trim()
    : fallback;
}

function windowFor(window, index, now) {
  if (window?.idle || !Number.isFinite(window?.usedPercent) || window.usedPercent < 0) return [];
  const reset = Date.parse(window.resetAt);
  if (reset <= now) return [];
  const slot =
    typeof window.kind === "string" && /^[a-z0-9_-]{1,64}$/i.test(window.kind)
      ? window.kind
      : "other";
  const label = title(window.label, "Quota " + (index + 1));
  return [
    {
      id: slot + ":" + index,
      label,
      kind: kindFor(slot, label),
      usedPercent: Math.min(100, window.usedPercent),
      ...(Number.isFinite(reset) && { resetsAt: new Date(reset).toISOString() }),
    },
  ];
}

function accountFor(row, id, label, now, cost) {
  const status = (message) => ({ id, label: label + " · " + message, windows: [] });
  if (row.error) return status("Unavailable in CodexBar");
  if (Date.parse(row.updatedAt) < now - 30 * 60_000) return status("Out of date");
  const windows = Array.isArray(row.windows)
    ? row.windows.flatMap((window, index) => windowFor(window, index, now))
    : [];
  if (windows.length) return { id, label, windows };

  if (Number.isFinite(cost?.used) && cost.used >= 0) {
    if (Number.isFinite(cost.limit) && cost.limit > 0) {
      return {
        id,
        label,
        windows: [
          {
            id: "budget",
            label: "Budget",
            kind: "other",
            usedPercent: Math.min(100, (cost.used / cost.limit) * 100),
          },
        ],
      };
    }
    if (cost.currencyCode === "USD")
      return status("$" + cost.used.toFixed(2) + " spent · No cap reported");
  }
  return status("No quota reported");
}

export function quotas(snapshot, now = Date.now(), liteLLMCost) {
  if (snapshot?.schemaVersion !== 1 || !Array.isArray(snapshot.providers)) {
    throw new Error("Unexpected CodexBar dashboard");
  }
  const accounts = [];
  for (const row of snapshot.providers) {
    const key = row?.id;
    if (!row?.enabled || typeof key !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(key)) continue;
    const name = key === "factory" ? "Factory (Droid)" : title(row.name, key);
    const accent = row.display?.accentColor;
    // The T3 HTTP quota contract preserves IDs but strips additional display fields.
    const color = typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent) ? ":" + accent : "";
    const readings =
      Array.isArray(row.accounts) && row.accounts.some((a) => a?.active && a.windows?.length)
        ? row.accounts
        : [row];
    for (const [index, reading] of readings.entries()) {
      if (!reading) continue;
      const label = readings.length > 1 ? name + " (" + (index + 1) + ")" : name;
      accounts.push(
        accountFor(
          reading,
          key + ":" + (index + 1) + color,
          label,
          now,
          key === "litellm" && readings.length === 1 ? liteLLMCost : undefined,
        ),
      );
    }
  }
  return { version: 1, accounts };
}

// The lightweight usage command omits display metadata. Keep the dashboard's account ID,
// color and title and only replace the windows of a matching single-account provider.
export function updateAccount(previous, row, now = Date.now()) {
  const [provider] = previous.id.split(":");
  const usage = row?.usage;
  if (row?.provider !== provider || row.error || !usage) return previous;
  const windows = [];
  for (const [slot, kind] of [
    ["primary", "session"],
    ["secondary", "weekly"],
    ["tertiary", "tertiary"],
  ]) {
    const value = usage[slot];
    if (value)
      windows.push({
        kind,
        label: row.rateWindowLabels?.[slot] ?? kind,
        usedPercent: value.usedPercent,
        resetAt: value.resetsAt,
      });
  }
  for (const { id, title, window } of usage.extraRateWindows ?? []) {
    windows.push({
      kind: id,
      label: title,
      usedPercent: window?.usedPercent,
      resetAt: window?.resetsAt,
    });
  }
  return accountFor(
    { windows, updatedAt: usage.updatedAt },
    previous.id,
    previous.label.split(" · ")[0],
    now,
    usage.providerCost,
  );
}
