import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MarkdownMemoryStore } from "../../src/server/runtime/memory-store.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-mem-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("MarkdownMemoryStore", () => {
  it("appends, reads, replaces, and hashes delimited entries", async () => {
    const dir = makeTempDir();
    const memPath = path.join(dir, "LongTermMEMORY.md");
    const store = new MarkdownMemoryStore(memPath);

    const h0 = await store.hash();
    const a1 = await store.append("First fact");
    const a2 = await store.append("Second fact");
    expect(a1.sha256).not.toBe(h0);
    expect(a2.sha256).not.toBe(a1.sha256);

    const read1 = await store.read();
    expect(read1.entries).toHaveLength(2);
    expect(read1.entries[0]?.content).toBe("First fact");

    await store.replace(a1.entryId, "Updated first fact");
    const read2 = await store.read();
    expect(read2.entries[0]?.content).toBe("Updated first fact");
    expect(read2.entries[1]?.content).toBe("Second fact");
  });
});
