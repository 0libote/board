// Linux: cargo build --release && NODE=node bun scripts/benchmark.ts [path/to/old/server.js]
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import type { Task, Workspace } from "../src/generated";

const ticks = Number(execFileSync("getconf", ["CLK_TCK"]));
const host = "127.0.0.1";
const baseline = process.argv[2];
const node = process.env.NODE || "node";
const count = 30;
const interval = 100;
const repeats = 3;
type Mode = "node-full" | "rust-full" | "rust-task";

function sample(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8").split(" ");
  const status = readFileSync(`/proc/${pid}/status`, "utf8");
  return {
    time: performance.now(),
    cpu: (Number(stat[13]) + Number(stat[14])) / ticks,
    rss: Number(status.match(/VmRSS:\s+(\d+)/)?.[1]) / 1024,
  };
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((values.length - 1) / 2)] +
      sorted[Math.floor(values.length / 2)]) /
    2
  );
}

async function trial(mode: Mode, size: number) {
  const socket = createServer();
  socket.listen(0, host);
  await once(socket, "listening");
  const address = socket.address();
  if (!address || typeof address === "string")
    throw Error("Missing TCP address");
  const port = String(address.port);
  const origin = `http://${host}:${port}`;
  socket.close();
  await once(socket, "close");
  const dir = mkdtempSync(join(tmpdir(), "board-bench-"));
  const start = performance.now();
  const child = spawn(
    mode === "node-full" ? node : "target/release/board",
    mode === "node-full" ? [baseline] : [],
    {
      env: { ...process.env, HOST: host, PORT: port, DATA_DIR: dir },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  let cookie = "";
  async function request(path: string, method = "GET", body?: string) {
    const response = await fetch(origin + "/api/" + path, {
      method,
      body,
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`${method} ${path}: ${response.status}`);
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return response.text();
  }
  try {
    await once(child, "spawn");
    const pid = child.pid;
    if (!pid) throw Error("Failed to spawn server");
    while (true) {
      if (child.exitCode !== null || performance.now() - start > 10000)
        throw Error("Server failed to start");
      const health = await fetch(origin + "/health", {
        signal: AbortSignal.timeout(1000),
      }).catch(() => null);
      if (health?.ok && (await health.text()) === "ok") break;
      await wait(2);
    }
    const startupMs = performance.now() - start;
    await request(
      "setup",
      "POST",
      JSON.stringify({ username: "benchmark", password: crypto.randomUUID() }),
    );
    const workspace: Workspace = JSON.parse(await request("workspace"));
    const board = workspace.projects[0];
    board.items = Array.from({ length: size }, (_, index) => ({
      id: index + 1,
      title: `Task ${index + 1}`,
      lane: board.lanes[0],
      type: "Feature",
      priority: "Medium",
      labels: [],
      module: "",
      due: "",
      notes: "",
      archived: false,
    }));
    board.next = size + 1;
    await request("workspace", "PUT", JSON.stringify(workspace));
    let revision = workspace.revision + 1;
    const single = mode === "rust-task";
    const path = single ? "tasks/1" : "workspace";
    const reads: number[] = [],
      edits: number[] = [];
    const idle = sample(pid);
    await wait(1000);
    const active = sample(pid);
    for (let i = 0; i < count; i++) {
      const startRead = performance.now();
      const result = await request(path);
      reads.push(performance.now() - startRead);
      const state: Workspace = single ? workspace : JSON.parse(result);
      const item: Task = single
        ? JSON.parse(result)
        : state.projects[0].items[0];
      item.title = `Edit ${i}`;
      const body = JSON.stringify(single ? { revision, item } : state);
      const startEdit = performance.now();
      await request(path, single ? "PATCH" : "PUT", body);
      edits.push(performance.now() - startEdit);
      revision++;
      await wait(
        Math.max(0, active.time + (i + 1) * interval - performance.now()),
      );
    }
    const end = sample(pid);
    const final: Workspace = JSON.parse(await request("workspace"));
    if (
      final.revision !== revision ||
      final.projects[0].items[0].title !== `Edit ${count - 1}`
    )
      throw Error("Missing writes");
    const cpu = (a: typeof idle, b: typeof idle) =>
      (100000 * (b.cpu - a.cpu)) / (b.time - a.time);
    return {
      startupMs,
      idleMiB: active.rss,
      idleCpuPct: cpu(idle, active),
      activeMiB: end.rss,
      activeCpuPct: cpu(active, end),
      readMs: median(reads),
      editMs: median(edits),
      pairsPerSec: (count * 1000) / (end.time - active.time),
    };
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

const modes: Mode[] = ["rust-full", "rust-task"];
if (baseline) modes.unshift("node-full");
for (const size of [100, 1000]) {
  const results = new Map<Mode, Awaited<ReturnType<typeof trial>>[]>();
  for (let i = 0; i < repeats; i++) {
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(i + j) % modes.length];
      const row = await trial(mode, size);
      console.log(JSON.stringify({ size, mode, trial: i + 1, ...row }));
      if (!results.has(mode)) results.set(mode, []);
      results.get(mode)!.push(row);
    }
  }
  for (const [mode, rows] of results) {
    const summary = Object.fromEntries(
      Object.keys(rows[0]).map((key) => {
        const values = rows.map((row) => row[key as keyof typeof row]);
        return [
          key,
          {
            median: median(values),
            min: Math.min(...values),
            max: Math.max(...values),
          },
        ];
      }),
    );
    console.log(JSON.stringify({ size, mode, summary }));
  }
}
