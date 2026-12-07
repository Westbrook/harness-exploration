import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  resolveSkillDefinition,
  resolveSubagentDefinition,
} from "../../src/server/runtime/subagent-runner.js";
import { openDatabase } from "../../src/server/storage/db.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-sub-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Subagent & Skill definition resolution", () => {
  it("parses frontmatter for AGENT.md and SKILL.md cleanly", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);

    const snap = store.createSnapshot({
      parentSnapshotId: null,
      name: "Subagent Test",
      edits: [
        {
          component: "subagents",
          relPath: "sub_agents/fact_checker/AGENT.md",
          content:
            "---\nname: fact_checker\nmode: subagent\ndescription: Verify claims\n---\nCheck every claim.",
        },
        {
          component: "skills",
          relPath: "skills/release-notes/SKILL.md",
          content: "---\nname: release-notes\ndescription: Draft notes\n---\nWrite bullet notes.",
        },
      ],
    });

    const sub = resolveSubagentDefinition(snap, "fact_checker");
    expect(sub?.description).toBe("Verify claims");
    expect(sub?.instructions).toBe("Check every claim.");

    const skill = resolveSkillDefinition(snap, "release-notes");
    expect(skill?.body).toBe("Write bullet notes.");

    db.close();
  });
});
