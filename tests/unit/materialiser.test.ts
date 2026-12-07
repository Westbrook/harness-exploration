import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { materialiseRun } from "../../src/server/materialiser/harness2-materialiser.js";
import { openDatabase } from "../../src/server/storage/db.js";
import { SnapshotStore } from "../../src/server/storage/snapshot-store.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-mat-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      // Restore write perms before removing read-only trees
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

describe("Harness2Materialiser", () => {
  it("materialises enabled components atomically to read-only tree and initializes writable delta", () => {
    const dir = makeTempDir();
    const db = openDatabase(dir);
    const store = new SnapshotStore(db);

    const snap = store.createSnapshot({
      parentSnapshotId: null,
      name: "Test Snapshot",
      edits: [
        { component: "system_prompt", relPath: "systemprompt.md", content: "System role" },
        { component: "guardrails", relPath: "guardrails.md", content: "Stay safe" },
        { component: "memory", relPath: "LongTermMEMORY.md", content: "Fact 1" },
      ],
      disabledComponents: ["guardrails"],
    });

    const paths = materialiseRun(dir, snap, "run_test1");
    expect(fs.existsSync(path.join(paths.treeDir, "systemprompt.md"))).toBe(true);
    expect(fs.existsSync(path.join(paths.treeDir, "guardrails.md"))).toBe(false);
    expect(fs.readFileSync(paths.deltaMemoryPath, "utf8")).toBe("Fact 1");
    expect(fs.existsSync(paths.deltaWorkspaceDir)).toBe(true);
    expect(fs.existsSync(path.join(dir, "runs", "run_test1", ".staging"))).toBe(false);

    // Delta memory is writable
    fs.writeFileSync(paths.deltaMemoryPath, "Fact 1\nFact 2", "utf8");
    expect(fs.readFileSync(paths.deltaMemoryPath, "utf8")).toContain("Fact 2");

    db.close();
  });
});
