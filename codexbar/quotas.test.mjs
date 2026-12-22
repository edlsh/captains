import assert from "node:assert/strict";
import test from "node:test";
import { quotas, updateAccount } from "./quotas.mjs";

const now = Date.parse("2030-04-01T23:20:00Z");

test("keeps native and extra providers, CodexBar colors and reset clocks without leaking identity or errors", () => {
  const result = quotas(
    {
      schemaVersion: 1,
      providers: [
        {
          id: "codex",
          enabled: true,
          name: "Codex",
          windows: [{ kind: "weekly", label: "Weekly", usedPercent: 0 }],
        },
        { id: "claude", enabled: true, name: "Claude", error: { message: "private diagnostics" } },
        {
          id: "factory",
          enabled: true,
          display: { accentColor: "#FF6B35" },
          identity: { accountEmail: "person@example.org" },
          windows: [
            {
              kind: "weekly",
              label: "Weekly",
              usedPercent: 63,
              resetAt: "2030-04-02T13:00:00-05:00",
            },
            { kind: "factory-core-7d", label: "Core 7-day", usedPercent: 1.5 },
          ],
        },
        { id: "exa", enabled: false, windows: [] },
      ],
    },
    now,
  );
  assert.deepEqual(result, {
    version: 1,
    accounts: [
      {
        id: "codex:1",
        label: "Codex",
        windows: [{ id: "weekly:0", kind: "weekly", label: "Weekly", usedPercent: 0 }],
      },
      { id: "claude:1", label: "Claude · Unavailable in CodexBar", windows: [] },
      {
        id: "factory:1:#FF6B35",
        label: "Factory (Droid)",
        windows: [
          {
            id: "weekly:0",
            label: "Weekly",
            kind: "weekly",
            usedPercent: 63,
            resetsAt: "2030-04-02T18:00:00.000Z",
          },
          { id: "factory-core-7d:1", label: "Core 7-day", kind: "weekly", usedPercent: 1.5 },
        ],
      },
    ],
  });
});

test("keeps separate accounts without duplicating the selected one or counting stale, expired or idle windows", () => {
  const snapshot = {
    schemaVersion: 1,
    providers: [
      {
        id: "grok",
        name: "Grok",
        enabled: true,
        display: { accentColor: "invalid" },
        windows: [{ usedPercent: 90 }],
        accounts: [
          {
            active: true,
            windows: [
              { kind: "session", label: "Weekly", usedPercent: 101 },
              { usedPercent: 2, resetAt: "2030-04-01T23:19:59Z" },
              { usedPercent: 0, idle: true },
              { usedPercent: null },
            ],
          },
          { active: false, updatedAt: "2030-04-01T01:00:00Z", windows: [{ usedPercent: 45 }] },
        ],
      },
    ],
  };
  const { accounts } = quotas(snapshot, now);
  assert.deepEqual(
    accounts.map((a) => [a.id, a.windows.map((w) => [w.kind, w.usedPercent])]),
    [
      ["grok:1", [["weekly", 100]]],
      ["grok:2", []],
    ],
  );
});

test("only turns spend into a bar when CodexBar reports a positive cap", () => {
  const snapshot = { schemaVersion: 1, providers: [{ id: "litellm", enabled: true, windows: [] }] };
  const uncapped = quotas(snapshot, now, { used: 25, limit: 0, currencyCode: "USD" }).accounts[0];
  assert.match(uncapped.label, /\$25\.00 spent/);
  assert.deepEqual(uncapped.windows, []);
  const capped = quotas(snapshot, now, { used: 25, limit: 100, currencyCode: "USD" }).accounts[0];
  assert.equal(capped.windows[0].usedPercent, 25);
});

test("a quick refresh updates both plan and model windows while preserving color, and isolates failures", () => {
  const prior = { id: "factory:1:#FF6B35", label: "Droid", windows: [] };
  const refreshed = updateAccount(
    prior,
    {
      provider: "factory",
      rateWindowLabels: { primary: "5-hour" },
      usage: {
        primary: { usedPercent: 12 },
        extraRateWindows: [{ id: "core-7d", title: "Core 7-day", window: { usedPercent: 35 } }],
      },
    },
    now,
  );
  assert.equal(refreshed.id, prior.id);
  assert.deepEqual(
    refreshed.windows.map((w) => [w.kind, w.usedPercent]),
    [
      ["session", 12],
      ["weekly", 35],
    ],
  );
  assert.deepEqual(
    updateAccount(refreshed, { provider: "factory", error: { message: "timeout" } }, now),
    refreshed,
  );
  assert.deepEqual(updateAccount(refreshed, { provider: "codex", usage: {} }, now), refreshed);
});
