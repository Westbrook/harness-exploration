import type {
  ComponentBudgetConfig,
  CreateSnapshotRequest,
  RunConfigOverrides,
  RunDetailResponse,
  RunRecord,
  SnapshotRecord,
  SnapshotWithFiles,
  StarterPromptEntry,
  TrajectoryEvent,
} from "../../shared/types.js";

export interface ServerMetaResponse {
  modelTag: string;
  modelClientMode: "ollama" | "stub";
  activeRunId: string | null;
  defaults: ComponentBudgetConfig;
  ceilings: ComponentBudgetConfig;
  starterPrompts: StarterPromptEntry[];
}

export interface ReadinessResponse {
  ok: boolean;
  db: boolean;
  model: { ok: boolean; reason?: string };
  mode: "ollama" | "stub";
  modelTag: string;
}

export interface ApiClient {
  getMeta(): Promise<ServerMetaResponse>;
  getReady(): Promise<ReadinessResponse>;
  listSnapshots(): Promise<SnapshotRecord[]>;
  getSnapshot(snapshotId: string): Promise<SnapshotWithFiles>;
  createSnapshot(req: CreateSnapshotRequest): Promise<SnapshotWithFiles>;
  listRuns(): Promise<RunRecord[]>;
  createRun(input: {
    snapshotId: string;
    parentRunId?: string | null;
    modelTag?: string;
    configOverrides?: RunConfigOverrides;
  }): Promise<RunRecord>;
  getRunDetail(runId: string): Promise<RunDetailResponse>;
  sendTurn(runId: string, message: string): Promise<void>;
  cancelRun(runId: string): Promise<void>;
  cancelActiveRun(): Promise<{ cancelled: boolean; runId: string | null }>;
  saveMemorySnapshot(runId: string, name?: string): Promise<SnapshotWithFiles>;
  fetchEventsAfterSeq(runId: string, afterSeq: number): Promise<TrajectoryEvent[]>;
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status}): ${url}`);
  }
  return data;
}

export class HttpApiClient implements ApiClient {
  async getMeta(): Promise<ServerMetaResponse> {
    return await jsonRequest<ServerMetaResponse>("/api/meta");
  }

  async getReady(): Promise<ReadinessResponse> {
    const res = await fetch("/readyz");
    return (await res.json()) as ReadinessResponse;
  }

  async listSnapshots(): Promise<SnapshotRecord[]> {
    const data = await jsonRequest<{ snapshots: SnapshotRecord[] }>("/api/snapshots");
    return data.snapshots;
  }

  async getSnapshot(snapshotId: string): Promise<SnapshotWithFiles> {
    const data = await jsonRequest<{ snapshot: SnapshotWithFiles }>(
      `/api/snapshots/${encodeURIComponent(snapshotId)}`,
    );
    return data.snapshot;
  }

  async createSnapshot(req: CreateSnapshotRequest): Promise<SnapshotWithFiles> {
    const data = await jsonRequest<{ snapshot: SnapshotWithFiles }>("/api/snapshots", {
      method: "POST",
      body: JSON.stringify(req),
    });
    return data.snapshot;
  }

  async listRuns(): Promise<RunRecord[]> {
    const data = await jsonRequest<{ runs: RunRecord[] }>("/api/runs");
    return data.runs;
  }

  async createRun(input: {
    snapshotId: string;
    parentRunId?: string | null;
    modelTag?: string;
    configOverrides?: RunConfigOverrides;
  }): Promise<RunRecord> {
    const data = await jsonRequest<{ run: RunRecord }>("/api/runs", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.run;
  }

  async getRunDetail(runId: string): Promise<RunDetailResponse> {
    return await jsonRequest<RunDetailResponse>(`/api/runs/${encodeURIComponent(runId)}`);
  }

  async sendTurn(runId: string, message: string): Promise<void> {
    await jsonRequest<{ accepted: boolean }>(`/api/runs/${encodeURIComponent(runId)}/turns`, {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  }

  async cancelRun(runId: string): Promise<void> {
    await jsonRequest<{ cancelled: boolean }>(`/api/runs/${encodeURIComponent(runId)}/cancel`, {
      method: "POST",
    });
  }

  async cancelActiveRun(): Promise<{ cancelled: boolean; runId: string | null }> {
    return await jsonRequest<{ cancelled: boolean; runId: string | null }>(
      "/api/runs/active/cancel",
      { method: "POST" },
    );
  }

  async saveMemorySnapshot(runId: string, name?: string): Promise<SnapshotWithFiles> {
    const data = await jsonRequest<{ snapshot: SnapshotWithFiles }>(
      `/api/runs/${encodeURIComponent(runId)}/save-memory-snapshot`,
      {
        method: "POST",
        body: JSON.stringify({ name }),
      },
    );
    return data.snapshot;
  }

  async fetchEventsAfterSeq(runId: string, afterSeq: number): Promise<TrajectoryEvent[]> {
    const data = await jsonRequest<{ events: TrajectoryEvent[] }>(
      `/api/runs/${encodeURIComponent(runId)}/events?after_seq=${afterSeq}&format=json`,
    );
    return data.events;
  }
}
