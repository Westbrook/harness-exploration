import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  assembleTurnEnvelope,
  BudgetOverflowError,
  projectEnvelopeToMessages,
} from "../../src/server/runtime/envelope.js";
import { openDatabase } from "../../src/server/storage/db.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-env-test-"));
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

describe("TurnEnvelope budgeting & progressive disclosure", () => {
  it("truncates oversized memory while protecting system_prompt and building offered catalogs", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);

    const snap = store.createSnapshot({
      parentSnapshotId: null,
      name: "Budget Test",
      edits: [
        { component: "system_prompt", relPath: "systemprompt.md", content: "Base role." },
        { component: "guardrails", relPath: "guardrails.md", content: "Never lie." },
        {
          component: "skills",
          relPath: "skills/release-notes/SKILL.md",
          content:
            "---\nname: release-notes\ndescription: Draft concise release notes\n---\nFull body",
        },
        {
          component: "scripts",
          relPath: "scripts/word_stats.py",
          content: "# Count words in stdin\nprint('ok')\n",
        },
      ],
    });

    const hugeMemory = "x".repeat(20_000);
    const env = assembleTurnEnvelope({
      runId: "run_1",
      turnId: "turn_1",
      stepId: "step_1",
      snapshot: snap,
      numCtx: 2048,
      liveMemoryMarkdown: hugeMemory,
    });

    expect(env.truncatedComponents).toContain("memory");
    expect(env.offered.skills).toEqual([
      { name: "release-notes", description: "Draft concise release notes" },
    ]);
    expect(env.offered.scripts).toEqual([
      { name: "word_stats.py", description: "Count words in stdin" },
    ]);

    const msgs = projectEnvelopeToMessages(env, [], [{ role: "user", content: "Hi" }]);
    expect(msgs[0]?.role).toBe("system");
    expect(msgs[0]?.content).toContain("[c1:system_prompt]");
    expect(msgs[0]?.content).toContain("[c2:guardrails]");
    expect(msgs[0]?.content).not.toContain("Full body");

    db.close();
  });

  it("throws BudgetOverflowError when pinned system_prompt + guardrails exceed available prompt budget", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);

    const snap = store.createSnapshot({
      parentSnapshotId: null,
      name: "Overflow Test",
      edits: [
        { component: "system_prompt", relPath: "systemprompt.md", content: "A".repeat(4000) },
      ],
    });

    expect(() =>
      assembleTurnEnvelope({
        runId: "run_1",
        turnId: "turn_1",
        stepId: "step_1",
        snapshot: snap,
        numCtx: 512,
        liveMemoryMarkdown: "",
      }),
    ).toThrow(BudgetOverflowError);

    db.close();
  });
});
