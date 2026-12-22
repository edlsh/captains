import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { quotas, updateAccount } from "./quotas.mjs";

const cli = "/Applications/CodexBar.app/Contents/Helpers/CodexBarCLI";
const port = 59743;
const digest = Buffer.from(process.env.QUOTA_BEARER_SHA256 ?? "", "hex");
if (digest.length !== 32) throw new Error("Missing quota source configuration");

const minute = 60_000;
const cacheDir = join(homedir(), "Library/Caches/local.t3-codexbar");
const cache = join(cacheDir, "limits.json");
const maxAge = 20 * minute;
let snapshot;
let lastRequest = 0;
let nextRefresh = 0;
let loading = false;
let failed = false;

try {
  const saved = JSON.parse(readFileSync(cache, "utf8"));
  if (
    saved.version === 1 &&
    saved.at <= Date.now() &&
    saved.at > Date.now() - maxAge &&
    saved.accounts?.every(
      (a) => typeof a?.id === "string" && typeof a.label === "string" && Array.isArray(a.windows),
    )
  ) {
    snapshot = saved;
  }
} catch {
  // First launch or the OS evicted the cache.
}

function publish(report) {
  snapshot = { ...report, at: Date.now() };
  try {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    writeFileSync(cache + ".new", JSON.stringify(snapshot), { mode: 0o600 });
    renameSync(cache + ".new", cache);
  } catch {
    // A read-only cache directory must not prevent in-memory refreshes.
  }
}

function readCodexBar(args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(
      cli,
      args,
      { timeout, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        try {
          // A single provider failure can set exit code 1 while the other rows are valid.
          if (error && error.code !== 1) throw error;
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("CodexBar did not return a snapshot"));
        }
      },
    );
  });
}

async function updateVisibleAccounts() {
  const providers = await readCodexBar(["config", "providers", "--json"], 3000);
  const enabled = new Set(providers.filter((p) => p.enabled).map((p) => p.provider));
  const rows = snapshot.accounts;
  const queue = rows.filter((row) => {
    const [key] = row.id.split(":");
    // Account selection, idle model groups and newly enabled providers need the full dashboard.
    return (
      enabled.has(key) &&
      key !== "antigravity" &&
      (row.windows.length || key === "litellm") &&
      rows.filter((other) => other.id.split(":")[0] === key).length === 1
    );
  });
  if (!queue.length) return false;
  let updated = 0;
  async function worker() {
    while (queue.length) {
      const previous = queue.shift();
      const provider = previous.id.split(":")[0];
      try {
        const readings = await readCodexBar(
          ["usage", "--json", "--json-only", "--provider", provider, "--web-timeout", "4"],
          15000,
        );
        if (readings.length !== 1) continue;
        const next = updateAccount(previous, readings[0]);
        if (next === previous) continue;
        rows[rows.indexOf(previous)] = next;
        updated++;
      } catch {
        // Keep the last reading until the next dashboard reports the account's status.
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
  if (!updated) throw new Error("No provider replied");
  return true;
}

async function refresh(full = false) {
  const now = Date.now();
  if (loading || (!full && now < nextRefresh)) return;
  loading = true;
  try {
    if (!full && snapshot && now - snapshot.at < 4 * minute && (await updateVisibleAccounts())) {
      failed = false;
      nextRefresh = Date.now() + 15_000;
      return;
    }
    const dashboard = await readCodexBar(
      ["dashboard", "--identity", "redacted", "--no-cost", "--timeout", "45"],
      55000,
    );
    // LiteLLM's budget is only available from the usage command.
    const needsBudget = dashboard.providers.some(
      (p) => p?.id === "litellm" && p.enabled && !p.error && !p.windows?.length,
    );
    const budget = needsBudget
      ? await readCodexBar(["usage", "--provider", "litellm", "--json", "--json-only"], 10000)
          .then((rows) => rows[0]?.usage?.providerCost)
          .catch(() => undefined)
      : undefined;
    const next = quotas(dashboard, Date.now(), budget);
    if (next.accounts.length && dashboard.providers.every((p) => p.error))
      throw new Error("Offline");
    publish(next);
    failed = false;
    nextRefresh = Date.now() + 15_000;
  } catch {
    failed = true;
    nextRefresh = Date.now() + minute;
  } finally {
    loading = false;
  }
}

function currentReport() {
  lastRequest = Date.now();
  void refresh();
  const valid = snapshot && lastRequest - snapshot.at < maxAge;
  const accounts = (valid ? snapshot.accounts : []).map((account) => {
    const windows = account.windows.filter(
      (w) => !w.resetsAt || Date.parse(w.resetsAt) > lastRequest,
    );
    if (account.windows.length && !windows.length) {
      return { ...account, label: account.label + " · Awaiting reset update", windows };
    }
    return { ...account, windows };
  });
  if (loading) {
    accounts.push({ id: "refreshing", label: "Refreshing CodexBar…", windows: [] });
  } else if (failed || !accounts.length) {
    const label = failed
      ? accounts.length
        ? "CodexBar unavailable · Showing last known limits"
        : "Could not refresh · Check CodexBar"
      : "No providers enabled in CodexBar";
    accounts.push({ id: "status", label, windows: [] });
  }
  return { version: 1, accounts };
}

const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (
    req.method !== "GET" ||
    req.url !== "/limits" ||
    req.headers.origin ||
    req.headers.host !== "127.0.0.1:" + port
  ) {
    return res.writeHead(404).end();
  }
  const candidate = createHash("sha256")
    .update(req.headers.authorization ?? "")
    .digest();
  if (!timingSafeEqual(candidate, digest)) return res.writeHead(401).end();

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(currentReport()));
});
server.listen(port, "127.0.0.1", () => {
  // Prime the cache at login, then keep it warm only while T3 is reading it.
  void refresh(true);
  setInterval(() => {
    if (Date.now() - lastRequest < 6 * minute) void refresh(true);
  }, 3 * minute).unref();
});
