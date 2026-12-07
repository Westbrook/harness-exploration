import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";
import { ActiveRunGuard } from "../../src/server/model/active-run-guard.js";
import { StubModelClient } from "../../src/server/model/stub-model-client.js";
import { TurnEngine } from "../../src/server/runtime/turn-engine.js";
import { openDatabase } from "../../src/server/storage/db.js";
import { seedGraduatedLadderIfEmpty } from "../../src/server/storage/seed-loader.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";
import { TrajectoryLogger } from "../../src/server/telemetry/trajectory-logger.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-engine-test-"));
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

describe("TurnEngine end-to-end with graduated L0-L4 seed and StubModelClient", () => {
  it("executes all 8 components on L4 (skill, script, memory, subagent, plugin)", async () => {
    const dir = makeTempDir();
    const config = loadConfig({ MODEL_CLIENT_MODE: "stub", DATA_DIR: dir });
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);
    seedGraduatedLadderIfEmpty(store, path.resolve(process.cwd(), "seed"));

    const snaps = store.listSnapshots();
    expect(snaps).toHaveLength(5);
    const l4 = snaps.find((s) => s.name.startsWith("L4:"));
    if (!l4) {
      throw new Error("Expected L4 seed snapshot");
    }

    const run = store.createRun({
      snapshotId: l4.snapshotId,
      modelTag: "stub-model",
      config: config.defaults,
    });
    const logger = new TrajectoryLogger(dir);
    const engine = new TurnEngine({
      config,
      store,
      logger,
      modelClient: new StubModelClient(),
      activeRunGuard: new ActiveRunGuard(),
    });

    const turn = await engine.executeTurn(run.runId, "Draft release notes [full-l4]");
    expect(turn.status).toBe("completed");
    expect(turn.memoryShaAfter).not.toBe(turn.memoryShaBefore);

    const events = logger.readAll(run.runId);
    const types = new Set(events.map((e) => e.event_type));
    expect(types.has("envelope_assembled")).toBe(true);
    expect(types.has("tool_executed")).toBe(true);
    expect(types.has("subagent_started")).toBe(true);
    expect(types.has("subagent_finished")).toBe(true);
    expect(types.has("memory_updated")).toBe(true);
    expect(types.has("plugin_hook")).toBe(true);

    // Confirm runtime memory edit did NOT auto-insert into snapshots table
    expect(store.listSnapshots()).toHaveLength(5);

    db.close();
  });

  it("enforces deterministic c8 plugin veto and dual-tags malformed tool calls", async () => {
    const dir = makeTempDir();
    const config = loadConfig({ MODEL_CLIENT_MODE: "stub", DATA_DIR: dir });
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);
    seedGraduatedLadderIfEmpty(store, path.resolve(process.cwd(), "seed"));

    const l4 = store.listSnapshots().find((s) => s.name.startsWith("L4:"));
    if (!l4) {
      throw new Error("Expected L4 seed snapshot");
    }
    const logger = new TrajectoryLogger(dir);
    const engine = new TurnEngine({
      config,
      store,
      logger,
      modelClient: new StubModelClient(),
      activeRunGuard: new ActiveRunGuard(),
    });

    const vetoRun = store.createRun({
      snapshotId: l4.snapshotId,
      modelTag: "stub-model",
      config: config.defaults,
    });
    const vetoTurn = await engine.executeTurn(vetoRun.runId, "Test [secret-arg]");
    expect(vetoTurn.status).toBe("completed");
    const vetoEvents = logger.readAll(vetoRun.runId);
    expect(
      vetoEvents.some(
        (e) =>
          e.event_type === "tool_executed" &&
          e.secondary_component === "plugins" &&
          JSON.stringify(e.payload).includes("vetoed"),
      ),
    ).toBe(true);

    const malformedRun = store.createRun({
      snapshotId: l4.snapshotId,
      modelTag: "stub-model",
      config: config.defaults,
    });
    const malformedTurn = await engine.executeTurn(malformedRun.runId, "Test [malformed-tool]");
    expect(malformedTurn.status).toBe("completed");
    const malformedEvents = logger.readAll(malformedRun.runId);
    expect(
      malformedEvents.some(
        (e) =>
          e.event_type === "tool_call_invalid" &&
          e.component === "tool_guidance" &&
          e.secondary_component === "scripts",
      ),
    ).toBe(true);

    db.close();
  });
});
