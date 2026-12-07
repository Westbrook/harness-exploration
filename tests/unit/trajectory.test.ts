import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { TrajectoryLogger } from "../../src/server/telemetry/trajectory-logger.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-traj-test-"));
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

describe("TrajectoryLogger & Redactor", () => {
  it("redacts secrets before persisting and streaming and recovers from truncated trailing JSONL", () => {
    const dir = makeTempDir();
    const logger = new TrajectoryLogger(dir);
    const streamed: string[] = [];

    const unsub = logger.subscribe("run_1", (event) => {
      streamed.push(JSON.stringify(event.payload));
    });

    logger.append({
      runId: "run_1",
      turnId: "turn_1",
      stepId: "step_1",
      snapshotId: "snap_1",
      eventType: "tool_executed",
      component: "scripts",
      payload: {
        header: "Authorization: Bearer supersecretvalue123456",
        env: "OPENAI_API_KEY=sk-1234567890abcdef1234",
      },
    });
    unsub();

    expect(streamed[0]).not.toContain("supersecretvalue123456");
    expect(streamed[0]).not.toContain("sk-1234567890abcdef1234");
    expect(streamed[0]).toContain("[REDACTED]");

    // Simulate abrupt crash leaving truncated trailing line
    fs.appendFileSync(logger.trajectoryPath("run_1"), '{"schema_version":1,"seq":2,"trun', "utf8");

    const all = logger.readAll("run_1");
    expect(all).toHaveLength(1);
    expect(all[0]?.seq).toBe(1);
    expect(logger.readAfterSeq("run_1", 0)).toHaveLength(1);
    expect(logger.readAfterSeq("run_1", 1)).toHaveLength(0);
  });
});
