import crypto from "node:crypto";
import type Database from "better-sqlite3";
import {
  COMPONENT_KEYS,
  type ComponentBudgetConfig,
  type ComponentKey,
  type CreateSnapshotRequest,
  type RunRecord,
  type RunStatus,
  type SnapshotManifest,
  type SnapshotRecord,
  type SnapshotWithFiles,
  type TurnRecord,
  type TurnStatus,
} from "../../shared/types.js";

export const PINNED_SURFACE_VERSION = "opencode@6868817518876de8fd170c6a8354daca273b6191";

export function emptyManifest(): SnapshotManifest {
  return {
    system_prompt: [],
    guardrails: [],
    memory: [],
    tool_guidance: [],
    subagents: [],
    skills: [],
    scripts: [],
    plugins: [],
  };
}

export function sha256Text(content: string): string {
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

interface SnapshotRow {
  snapshot_id: string;
  parent_snapshot_id: string | null;
  name: string;
  description: string;
  manifest_json: string;
  disabled_components_json: string;
  surface_version: string;
  is_seed: number;
  created_at: string;
}

interface RunRow {
  run_id: string;
  parent_run_id: string | null;
  snapshot_id: string;
  model_tag: string;
  config_json: string;
  status: string;
  tree_rel_path: string;
  delta_rel_path: string;
  trajectory_rel_path: string;
  created_at: string;
  finished_at: string | null;
}

interface TurnRow {
  turn_id: string;
  run_id: string;
  seq: number;
  user_message: string;
  assistant_message: string | null;
  memory_sha_before: string | null;
  memory_sha_after: string | null;
  status: string;
  created_at: string;
  finished_at: string | null;
}

function mapSnapshotRow(row: SnapshotRow): SnapshotRecord {
  return {
    snapshotId: row.snapshot_id,
    parentSnapshotId: row.parent_snapshot_id,
    name: row.name,
    description: row.description,
    manifest: JSON.parse(row.manifest_json) as SnapshotManifest,
    disabledComponents: JSON.parse(row.disabled_components_json) as ComponentKey[],
    surfaceVersion: row.surface_version,
    isSeed: row.is_seed === 1,
    createdAt: row.created_at,
  };
}

function mapRunRow(row: RunRow): RunRecord {
  return {
    runId: row.run_id,
    parentRunId: row.parent_run_id,
    snapshotId: row.snapshot_id,
    modelTag: row.model_tag,
    config: JSON.parse(row.config_json) as ComponentBudgetConfig,
    status: row.status as RunStatus,
    treeRelPath: row.tree_rel_path,
    deltaRelPath: row.delta_rel_path,
    trajectoryRelPath: row.trajectory_rel_path,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

function mapTurnRow(row: TurnRow): TurnRecord {
  return {
    turnId: row.turn_id,
    runId: row.run_id,
    seq: row.seq,
    userMessage: row.user_message,
    assistantMessage: row.assistant_message,
    memoryShaBefore: row.memory_sha_before,
    memoryShaAfter: row.memory_sha_after,
    status: row.status as TurnStatus,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export class SnapshotStore {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    this.#db = db;
  }

  putBlob(content: string): string {
    const buf = Buffer.from(content, "utf8");
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    this.#db
      .prepare(
        `INSERT OR IGNORE INTO component_blobs (sha256, content, byte_length, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(sha256, buf, buf.byteLength, new Date().toISOString());
    return sha256;
  }

  getBlob(sha256: string): string | null {
    const row = this.#db
      .prepare("SELECT content FROM component_blobs WHERE sha256 = ?")
      .get(sha256) as { content: Buffer } | undefined;
    if (!row) {
      return null;
    }
    return row.content.toString("utf8");
  }

  createSnapshot(req: CreateSnapshotRequest, options?: { isSeed?: boolean }): SnapshotWithFiles {
    const createTx = this.#db.transaction(() => {
      const manifest: SnapshotManifest = emptyManifest();
      let disabled: ComponentKey[] = [];

      if (req.parentSnapshotId) {
        const parent = this.getSnapshot(req.parentSnapshotId);
        if (!parent) {
          throw new Error(`Parent snapshot not found: ${req.parentSnapshotId}`);
        }
        for (const key of COMPONENT_KEYS) {
          manifest[key] = parent.manifest[key].map((entry) => ({ ...entry }));
        }
        disabled = [...parent.disabledComponents];
      }

      if (req.disabledComponents !== undefined) {
        disabled = Array.from(new Set(req.disabledComponents));
      }

      for (const edit of req.edits) {
        const normalizedRel = edit.relPath.replace(/\\/g, "/").replace(/^\/+/, "");
        const entries = manifest[edit.component].filter((e) => e.relPath !== normalizedRel);
        if (edit.content !== null) {
          const sha256 = this.putBlob(edit.content);
          entries.push({ relPath: normalizedRel, sha256 });
          entries.sort((a, b) => a.relPath.localeCompare(b.relPath));
        }
        manifest[edit.component] = entries;
      }

      const snapshotId = `snap_${crypto.randomUUID().slice(0, 12)}`;
      const createdAt = new Date().toISOString();
      this.#db
        .prepare(
          `INSERT INTO snapshots (
            snapshot_id, parent_snapshot_id, name, description,
            manifest_json, disabled_components_json, surface_version, is_seed, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          snapshotId,
          req.parentSnapshotId,
          req.name,
          req.description ?? "",
          JSON.stringify(manifest),
          JSON.stringify(disabled),
          PINNED_SURFACE_VERSION,
          options?.isSeed ? 1 : 0,
          createdAt,
        );

      const created = this.getSnapshotWithFiles(snapshotId);
      if (!created) {
        throw new Error(`Failed to reload snapshot ${snapshotId}`);
      }
      return created;
    });

    return createTx();
  }

  getSnapshot(snapshotId: string): SnapshotRecord | null {
    const row = this.#db.prepare("SELECT * FROM snapshots WHERE snapshot_id = ?").get(snapshotId) as
      | SnapshotRow
      | undefined;
    return row ? mapSnapshotRow(row) : null;
  }

  getSnapshotWithFiles(snapshotId: string): SnapshotWithFiles | null {
    const record = this.getSnapshot(snapshotId);
    if (!record) {
      return null;
    }
    const files: SnapshotWithFiles["files"] = {
      system_prompt: [],
      guardrails: [],
      memory: [],
      tool_guidance: [],
      subagents: [],
      skills: [],
      scripts: [],
      plugins: [],
    };
    for (const key of COMPONENT_KEYS) {
      files[key] = record.manifest[key].map((entry) => ({
        relPath: entry.relPath,
        sha256: entry.sha256,
        content: this.getBlob(entry.sha256) ?? "",
      }));
    }
    return { ...record, files };
  }

  listSnapshots(): SnapshotRecord[] {
    const rows = this.#db
      .prepare("SELECT * FROM snapshots ORDER BY is_seed DESC, created_at ASC")
      .all() as SnapshotRow[];
    return rows.map(mapSnapshotRow);
  }

  createRun(input: {
    snapshotId: string;
    parentRunId?: string | null;
    modelTag: string;
    config: ComponentBudgetConfig;
  }): RunRecord {
    const snapshot = this.getSnapshot(input.snapshotId);
    if (!snapshot) {
      throw new Error(`Snapshot not found: ${input.snapshotId}`);
    }
    const runId = `run_${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    const treeRelPath = `runs/${runId}/tree`;
    const deltaRelPath = `runs/${runId}/delta`;
    const trajectoryRelPath = `runs/${runId}/trajectory.jsonl`;

    this.#db
      .prepare(
        `INSERT INTO runs (
          run_id, parent_run_id, snapshot_id, model_tag, config_json,
          status, tree_rel_path, delta_rel_path, trajectory_rel_path, created_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        runId,
        input.parentRunId ?? null,
        input.snapshotId,
        input.modelTag,
        JSON.stringify(input.config),
        "idle",
        treeRelPath,
        deltaRelPath,
        trajectoryRelPath,
        createdAt,
      );

    const run = this.getRun(runId);
    if (!run) {
      throw new Error(`Failed to reload run ${runId}`);
    }
    return run;
  }

  getRun(runId: string): RunRecord | null {
    const row = this.#db.prepare("SELECT * FROM runs WHERE run_id = ?").get(runId) as
      | RunRow
      | undefined;
    return row ? mapRunRow(row) : null;
  }

  listRuns(): RunRecord[] {
    const rows = this.#db.prepare("SELECT * FROM runs ORDER BY created_at DESC").all() as RunRow[];
    return rows.map(mapRunRow);
  }

  updateRunStatus(runId: string, status: RunStatus, finished = false): void {
    this.#db
      .prepare("UPDATE runs SET status = ?, finished_at = ? WHERE run_id = ?")
      .run(status, finished ? new Date().toISOString() : null, runId);
  }

  createTurn(input: {
    runId: string;
    userMessage: string;
    memoryShaBefore: string | null;
  }): TurnRecord {
    const seqRow = this.#db
      .prepare("SELECT COALESCE(MAX(seq), 0) AS max_seq FROM turns WHERE run_id = ?")
      .get(input.runId) as { max_seq: number };
    const seq = seqRow.max_seq + 1;
    const turnId = `turn_${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();

    this.#db
      .prepare(
        `INSERT INTO turns (
          turn_id, run_id, seq, user_message, assistant_message,
          memory_sha_before, memory_sha_after, status, created_at, finished_at
        ) VALUES (?, ?, ?, ?, NULL, ?, NULL, 'running', ?, NULL)`,
      )
      .run(turnId, input.runId, seq, input.userMessage, input.memoryShaBefore, createdAt);

    const row = this.#db.prepare("SELECT * FROM turns WHERE turn_id = ?").get(turnId) as TurnRow;
    return mapTurnRow(row);
  }

  updateTurn(
    turnId: string,
    patch: {
      assistantMessage?: string | null;
      memoryShaAfter?: string | null;
      status: TurnStatus;
    },
  ): void {
    this.#db
      .prepare(
        `UPDATE turns
         SET assistant_message = ?, memory_sha_after = ?, status = ?, finished_at = ?
         WHERE turn_id = ?`,
      )
      .run(
        patch.assistantMessage ?? null,
        patch.memoryShaAfter ?? null,
        patch.status,
        new Date().toISOString(),
        turnId,
      );
  }

  listTurns(runId: string): TurnRecord[] {
    const rows = this.#db
      .prepare("SELECT * FROM turns WHERE run_id = ? ORDER BY seq ASC")
      .all(runId) as TurnRow[];
    return rows.map(mapTurnRow);
  }
}
