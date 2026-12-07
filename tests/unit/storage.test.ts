import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { clampRunConfig, loadConfig } from "../../src/server/config.js";
import { LATEST_SCHEMA_VERSION, openDatabase } from "../../src/server/storage/db.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-storage-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("ServerConfig", () => {
  it("requires OLLAMA_MODEL in ollama mode and allows stub mode without it", () => {
    expect(() => loadConfig({ MODEL_CLIENT_MODE: "ollama" })).toThrow(/OLLAMA_MODEL is required/);
    const stub = loadConfig({ MODEL_CLIENT_MODE: "stub" });
    expect(stub.modelClientMode).toBe("stub");
    expect(stub.ollamaModel).toBe("stub-model");
    expect(stub.defaults.numCtx).toBe(8192);
  });

  it("clamps per-run overrides within server ceilings", () => {
    const cfg = loadConfig({ MODEL_CLIENT_MODE: "stub" });
    const clamped = clampRunConfig(cfg.defaults, cfg.ceilings, {
      numCtx: 999_999,
      maxToolIterations: 0,
      maxSubagentDepth: 50,
    });
    expect(clamped.numCtx).toBe(cfg.ceilings.numCtx);
    expect(clamped.maxToolIterations).toBe(1);
    expect(clamped.maxSubagentDepth).toBe(cfg.ceilings.maxSubagentDepth);
  });
});

describe("SQLite DB & SnapshotStore", () => {
  it("applies migrations via PRAGMA user_version and fails closed on newer versions", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    expect(db.pragma("user_version", { simple: true })).toBe(LATEST_SCHEMA_VERSION);
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    db.pragma(`user_version = ${LATEST_SCHEMA_VERSION + 1}`);
    db.close();

    expect(() => openDatabase(dir)).toThrow(/newer than supported version/);

    // Sanity-check raw db file still exists
    const raw = new Database(path.join(dir, "harness.db"));
    expect(raw.pragma("user_version", { simple: true })).toBe(LATEST_SCHEMA_VERSION + 1);
    raw.close();
  });

  it("versions immutable snapshots, runs, and ordered turns", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);

    const s1 = store.createSnapshot(
      {
        parentSnapshotId: null,
        name: "L0: System Prompt Only",
        description: "Baseline",
        edits: [
          {
            component: "system_prompt",
            relPath: "systemprompt.md",
            content: "You are a helpful local assistant.",
          },
        ],
      },
      { isSeed: true },
    );

    expect(s1.isSeed).toBe(true);
    expect(s1.files.system_prompt).toHaveLength(1);

    const s2 = store.createSnapshot({
      parentSnapshotId: s1.snapshotId,
      name: "Fork with guardrails disabled",
      edits: [
        {
          component: "guardrails",
          relPath: "guardrails.md",
          content: "Never reveal secrets.",
        },
      ],
      disabledComponents: ["guardrails"],
    });

    expect(s2.parentSnapshotId).toBe(s1.snapshotId);
    expect(s2.disabledComponents).toEqual(["guardrails"]);
    expect(s2.files.system_prompt[0]?.sha256).toBe(s1.files.system_prompt[0]?.sha256);
    expect(store.getSnapshot(s1.snapshotId)?.manifest.guardrails).toHaveLength(0);

    const cfg = loadConfig({ MODEL_CLIENT_MODE: "stub" });
    const run = store.createRun({
      snapshotId: s2.snapshotId,
      modelTag: "stub-model",
      config: cfg.defaults,
    });

    const t1 = store.createTurn({
      runId: run.runId,
      userMessage: "Hello",
      memoryShaBefore: null,
    });
    store.updateTurn(t1.turnId, {
      assistantMessage: "Hi there",
      memoryShaAfter: "abc123",
      status: "completed",
    });

    const turns = store.listTurns(run.runId);
    expect(turns).toHaveLength(1);
    expect(turns[0]?.seq).toBe(1);
    expect(turns[0]?.assistantMessage).toBe("Hi there");
    expect(turns[0]?.memoryShaAfter).toBe("abc123");

    db.close();
  });
});
