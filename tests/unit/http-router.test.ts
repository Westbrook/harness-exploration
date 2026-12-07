import fs from "node:fs";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { createHarnessServer } from "../../src/server/http/router.js";
import { ActiveRunGuard } from "../../src/server/model/active-run-guard.js";
import { StubModelClient } from "../../src/server/model/stub-model-client.js";
import { TurnEngine } from "../../src/server/runtime/turn-engine.js";
import { openDatabase } from "../../src/server/storage/db.js";
import {
  loadStarterPrompts,
  seedGraduatedLadderIfEmpty,
} from "../../src/server/storage/seed-loader.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";
import { TrajectoryLogger } from "../../src/server/telemetry/trajectory-logger.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-http-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      const chmodAll = (target: string): void => {
        if (!fs.existsSync(target)) return;
        const stat = fs.lstatSync(target);
        if (stat.isDirectory()) {
          fs.chmodSync(target, 0o755);
          for (const entry of fs.readdirSync(target)) {
            chmodAll(path.join(target, entry));
          }
        } else {
          fs.chmodSync(target, 0o644);
        }
      };
      chmodAll(dir);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("HTTP/SSE Router", () => {
  it("serves /healthz, /readyz, snapshots, runs, turns, catch-up events, and memory promotion", async () => {
    const dir = makeTempDir();
    const config = loadConfig({ MODEL_CLIENT_MODE: "stub", DATA_DIR: dir });
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);
    const seedRoot = path.resolve(process.cwd(), "seed");
    seedGraduatedLadderIfEmpty(store, seedRoot);

    const logger = new TrajectoryLogger(dir);
    const activeRunGuard = new ActiveRunGuard();
    const modelClient = new StubModelClient();
    const turnEngine = new TurnEngine({ config, store, logger, modelClient, activeRunGuard });

    const server = createHarnessServer({
      config,
      db,
      store,
      logger,
      modelClient,
      activeRunGuard,
      turnEngine,
      starterPrompts: loadStarterPrompts(seedRoot),
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    try {
      const health = await fetch(`${base}/healthz`);
      expect(health.status).toBe(200);

      const ready = await fetch(`${base}/readyz`);
      expect(ready.status).toBe(200);
      const readyJson = (await ready.json()) as { ok: boolean; mode: string };
      expect(readyJson.ok).toBe(true);
      expect(readyJson.mode).toBe("stub");

      const snapsRes = await fetch(`${base}/api/snapshots`);
      const snapsJson = (await snapsRes.json()) as {
        snapshots: Array<{ snapshotId: string; name: string }>;
      };
      expect(snapsJson.snapshots).toHaveLength(5);
      const l4 = snapsJson.snapshots.find((s) => s.name.startsWith("L4:"));
      if (!l4) throw new Error("Missing L4 seed");

      const runRes = await fetch(`${base}/api/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId: l4.snapshotId, configOverrides: { numCtx: 4096 } }),
      });
      expect(runRes.status).toBe(201);
      const { run } = (await runRes.json()) as {
        run: { runId: string; config: { numCtx: number } };
      };
      expect(run.config.numCtx).toBe(4096);

      const turnRes = await fetch(`${base}/api/runs/${run.runId}/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Draft release notes [full-l4]" }),
      });
      expect(turnRes.status).toBe(202);

      // Poll until turn finishes
      let detail: { run: { status: string }; events: Array<{ seq: number }> } = {
        run: { status: "running" },
        events: [],
      };
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 50));
        const dRes = await fetch(`${base}/api/runs/${run.runId}`);
        detail = (await dRes.json()) as typeof detail;
        if (detail.run.status === "completed") break;
      }
      expect(detail.run.status).toBe("completed");
      expect(detail.events.length).toBeGreaterThan(5);

      // Test JSON catch-up after_seq
      const catchUpRes = await fetch(
        `${base}/api/runs/${run.runId}/events?after_seq=2&format=json`,
      );
      const catchUpJson = (await catchUpRes.json()) as { events: Array<{ seq: number }> };
      expect(catchUpJson.events.every((e) => e.seq > 2)).toBe(true);

      // Promote delta memory to new immutable snapshot
      const memRes = await fetch(`${base}/api/runs/${run.runId}/save-memory-snapshot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Promoted Memory" }),
      });
      expect(memRes.status).toBe(201);

      // Start a slow turn, confirm 409 conflict, then force-cancel via /api/runs/active/cancel
      const slowRes = await fetch(`${base}/api/runs/${run.runId}/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Hold on [slow-cancel]" }),
      });
      expect(slowRes.status).toBe(202);
      await new Promise((r) => setTimeout(r, 50));

      const conflictRes = await fetch(`${base}/api/runs/${run.runId}/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Another turn" }),
      });
      expect(conflictRes.status).toBe(409);

      const forceCancelRes = await fetch(`${base}/api/runs/active/cancel`, { method: "POST" });
      expect(forceCancelRes.status).toBe(200);
      const fcJson = (await forceCancelRes.json()) as { cancelled: boolean; runId: string | null };
      expect(fcJson.cancelled).toBe(true);
      expect(fcJson.runId).toBe(run.runId);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      db.close();
    }
  });
});
