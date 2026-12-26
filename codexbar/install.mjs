// Run with node --experimental-import-meta-resolve install.mjs [--check].
// Only installation needs T3's schema and WebSocket client from the Captains checkout.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const home = homedir();
const checkout = process.env.CAPTAINS_DIR || join(home, "t3code-captains");
const base = pathToFileURL(join(checkout, "apps/server/package.json"));
const fromT3 = (name) => import(import.meta.resolve(name, base));
// T3 0.1.18 dropped the package root, so its names come from the modules that hold them.
const contracts = JSON.parse(
  readFileSync(join(checkout, "packages/contracts/package.json"), "utf8"),
).exports["."]
  ? [""]
  : ["/environment", "/providerUsageLimits", "/rpc"];
const t3 = Object.assign(
  {},
  ...(await Promise.all(contracts.map((path) => fromT3("@t3tools/contracts" + path)))),
);
const NodeWS = await fromT3("@effect/platform-node/NodeWS");
const Effect = await fromT3("effect/Effect");
const Layer = await fromT3("effect/Layer");
const Schema = await fromT3("effect/Schema");
const Socket = await fromT3("effect/socket/Socket");
const { RpcClient, RpcSerialization } = await fromT3("effect/rpc");

const label = "local.t3-codexbar";
const plist = join(home, "Library/LaunchAgents", label + ".plist");
const runtimeDir = join(home, "Library/Application Support/Captains/CodexBar");
const port = 59743;
const endpoint = "http://127.0.0.1:" + port + "/limits";
const sourceId = "http-codexbar";
const domain = "gui/" + process.getuid();
const t3Home = join(home, ".t3");
const cli = join(t3Home, "bin/t3");
let stage = "checking the local T3 connection";

function run(file, args, input) {
  return execFileSync(file, args, { input, encoding: "utf8", stdio: "pipe", timeout: 15000 });
}

async function settings(newKey) {
  const runtime = JSON.parse(readFileSync(join(t3Home, "userdata/server-runtime.json"), "utf8"));
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(runtime.origin)) throw new Error("Expected local T3");
  const url = new URL("/ws", runtime.origin);
  url.protocol = "ws:";
  url.searchParams.set(
    t3.ORCHESTRATION_PROTOCOL_QUERY_PARAM,
    String(t3.ORCHESTRATION_PROTOCOL_VERSION),
  );
  url.searchParams.set(t3.CLIENT_CAPABILITIES_QUERY_PARAM, t3.HTTP_USAGE_LIMIT_SOURCES_CAPABILITY);

  const session = JSON.parse(
    run(cli, [
      "auth",
      "session",
      "issue",
      "--base-dir",
      t3Home,
      "--label",
      "CodexBar setup",
      "--ttl",
      "1m",
      "--scope",
      "orchestration:read",
      ...(newKey ? ["--scope", "providers:manage"] : []),
      "--json",
    ]),
  );
  try {
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        Socket.layerWebSocket(url.toString(), {
          headers: { authorization: "Bearer " + session.token },
        }).pipe(Layer.provide(NodeWS.layerWebSocketConstructor)),
      ),
      Layer.provide(RpcSerialization.layerJson),
    );
    return await Effect.runPromise(
      Effect.gen(function* () {
        const client = yield* RpcClient.make(t3.WsRpcGroup);
        const current = yield* client[t3.WS_METHODS.serverGetSettings]({});
        const sources = current.usageLimitSources;
        if (sources[sourceId] || Object.values(sources).some((s) => s.url === endpoint))
          return "exists";
        if (!newKey) return "available";
        yield* client[t3.WS_METHODS.serverUpdateSettings]({
          patch: {
            usageLimitSources: {
              [sourceId]: {
                kind: "http",
                label: "CodexBar",
                enabled: true,
                url: endpoint,
                managementKey: newKey,
              },
            },
          },
        });
        return "connected";
      }).pipe(Effect.scoped, Effect.provide(protocol), Effect.timeout("15 seconds")),
    );
  } finally {
    run(cli, ["auth", "session", "revoke", "--base-dir", t3Home, session.sessionId]);
  }
}

async function install() {
  if ((await settings()) === "exists") {
    console.log("This source ID or URL already exists. Left unchanged.");
    return;
  }
  stage = "checking the LaunchAgent path, CodexBar app and local port";
  if (existsSync(plist)) throw new Error("Existing LaunchAgent");
  if (!existsSync("/Applications/CodexBar.app/Contents/Helpers/CodexBarCLI"))
    throw new Error("Missing CLI");
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(port, "127.0.0.1", () => probe.close(resolve));
  });
  if (process.argv.includes("--check")) {
    console.log("T3 reachable. Source ID and LaunchAgent path available.");
    return;
  }
  stage = "installing the local bridge";
  mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  for (const file of ["bridge.mjs", "quotas.mjs"]) {
    copyFileSync(join(import.meta.dirname, file), join(runtimeDir, file));
  }
  const key = randomBytes(32).toString("base64url");
  const authorization = "Bearer " + key;
  const agent = {
    Label: label,
    ProgramArguments: [
      existsSync("/opt/homebrew/bin/node") ? "/opt/homebrew/bin/node" : process.execPath,
      join(runtimeDir, "bridge.mjs"),
    ],
    ProcessType: "Background",
    KeepAlive: true,
    ThrottleInterval: 30,
    EnvironmentVariables: {
      PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin",
      QUOTA_BEARER_SHA256: createHash("sha256").update(authorization).digest("hex"),
    },
  };
  const xml = run("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], JSON.stringify(agent));
  writeFileSync(plist, xml, { flag: "wx", mode: 0o600 });
  let started = false;
  try {
    run("/bin/launchctl", ["bootstrap", domain, plist]);
    started = true;
    stage = "validating the first CodexBar reading";
    for (let attempt = 0; attempt < 90; attempt++) {
      await wait(1000);
      const response = await fetch(endpoint, {
        headers: { authorization },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
      if (!response) continue;
      if (!response.ok) throw new Error("Quota service rejected authentication");
      const data = Schema.decodeUnknownSync(t3.HttpQuotaResponse)(await response.json());
      if (
        !data.accounts.some((a) => a.id === "refreshing") &&
        data.accounts.some((a) => a.windows.length)
      ) {
        console.log("Validated", data.accounts.length, "CodexBar rows against T3.");
        stage = "registering the source in T3";
        if ((await settings(key)) !== "connected") throw new Error("Source changed during install");
        console.log("Connected. Open Usage → Limits.");
        return;
      }
      if (!data.accounts.some((a) => a.id === "refreshing")) break;
    }
    throw new Error("No live quotas");
  } catch (error) {
    if (started) run("/bin/launchctl", ["bootout", domain + "/" + label]);
    renameSync(plist, join(runtimeDir, label + ".disabled-" + Date.now()));
    throw error;
  }
}

install().catch((error) => {
  // RPC and CLI errors can contain raw payloads.
  console.error("Setup failed while", stage, error?._tag ?? error?.name ?? "");
  process.exitCode = 1;
});
