import { describe, expect, it } from "vitest";
import type {
  RunDetailResponse,
  SnapshotWithFiles,
  TrajectoryEvent,
} from "../../src/shared/types.js";
import type { ApiClient } from "../../src/web/state/api-client.js";
import { RunStore } from "../../src/web/state/run-store.js";

function makeEvent(seq: number, overrides: Partial<TrajectoryEvent> = {}): TrajectoryEvent {
  return {
    schema_version: 1,
    seq,
    timestamp: "2026-12-07T00:00:00.000Z",
    run_id: "run_a",
    turn_id: "turn_1",
    step_id: "step_1",
    parent_step_id: null,
    snapshot_id: "snap_1",
    event_type: "tool_executed",
    component: "scripts",
    payload: { args: { name: "word_stats.py" } },
    ...overrides,
  };
}

function makeFakeApi(
  detailByRun: Record<string, RunDetailResponse>,
  catchUpEvents: TrajectoryEvent[] = [],
): ApiClient {
  return {
    getMeta: async () => {
      throw new Error("not used");
    },
    getReady: async () => {
      throw new Error("not used");
    },
    listSnapshots: async () => [],
    getSnapshot: async () => {
      throw new Error("not used");
    },
    createSnapshot: async () => {
      throw new Error("not used");
    },
    listRuns: async () => [],
    createRun: async () => {
      throw new Error("not used");
    },
    getRunDetail: async (runId: string) => detailByRun[runId],
    sendTurn: async () => {},
    cancelRun: async () => {},
    cancelActiveRun: async () => ({ cancelled: false, runId: null }),
    saveMemorySnapshot: async () => {
      throw new Error("not used");
    },
    fetchEventsAfterSeq: async (_runId: string, afterSeq: number) =>
      catchUpEvents.filter((e) => e.seq > afterSeq),
  };
}

const baseSnap: SnapshotWithFiles = {
  snapshotId: "snap_1",
  parentSnapshotId: null,
  name: "L4",
  description: "",
  manifest: {
    system_prompt: [],
    guardrails: [],
    memory: [],
    tool_guidance: [],
    subagents: [],
    skills: [],
    scripts: [],
    plugins: [],
  },
  disabledComponents: ["guardrails"],
  surfaceVersion: "opencode@test",
  isSeed: true,
  createdAt: "2026-12-07T00:00:00.000Z",
  files: {
    system_prompt: [],
    guardrails: [],
    memory: [],
    tool_guidance: [],
    subagents: [],
    skills: [],
    scripts: [],
    plugins: [],
  },
};

describe("RunStore signals & isolation", () => {
  it("recovers from seq gaps, computes parent deltas, and isolates two RunStore instances", async () => {
    const parentDetail: RunDetailResponse = {
      run: {
        runId: "run_parent",
        parentRunId: null,
        snapshotId: "snap_1",
        modelTag: "stub",
        config: {
          numCtx: 8192,
          maxToolIterations: 8,
          maxToolRepairRetries: 2,
          maxSubagentDepth: 2,
          maxTotalStepsPerTurn: 16,
          turnTimeoutMs: 120_000,
        },
        status: "completed",
        treeRelPath: "",
        deltaRelPath: "",
        trajectoryRelPath: "",
        createdAt: "",
        finishedAt: "",
      },
      snapshot: baseSnap,
      turns: [],
      events: [],
    };

    const childDetail: RunDetailResponse = {
      ...parentDetail,
      run: { ...parentDetail.run, runId: "run_a", parentRunId: "run_parent" },
      events: [makeEvent(1)],
    };

    const missed = [makeEvent(2), makeEvent(3)];
    const api = makeFakeApi({ run_parent: parentDetail, run_a: childDetail }, missed);

    const store1 = new RunStore(api);
    const store2 = new RunStore(api);

    await store1.loadRun("run_a");
    await store1.applyIncomingEvent(makeEvent(3));

    expect(store1.events.get().map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(store1.attributions.get().guardrails.status).toBe("disabled");
    expect(store1.attributions.get().scripts.eventCount).toBe(3);
    expect(store1.attributions.get().scripts.deltaSummary).toContain("+3 evt");

    // Second store remains completely independent
    expect(store2.run.get()).toBeNull();
    expect(store2.events.get()).toHaveLength(0);
  });
});
