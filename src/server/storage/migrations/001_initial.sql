CREATE TABLE IF NOT EXISTS component_blobs (
  sha256 TEXT PRIMARY KEY,
  content BLOB NOT NULL,
  byte_length INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshots (
  snapshot_id TEXT PRIMARY KEY,
  parent_snapshot_id TEXT REFERENCES snapshots(snapshot_id),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  disabled_components_json TEXT NOT NULL,
  surface_version TEXT NOT NULL,
  is_seed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  run_id TEXT PRIMARY KEY,
  parent_run_id TEXT REFERENCES runs(run_id),
  snapshot_id TEXT NOT NULL REFERENCES snapshots(snapshot_id),
  model_tag TEXT NOT NULL,
  config_json TEXT NOT NULL,
  status TEXT NOT NULL,
  tree_rel_path TEXT NOT NULL,
  delta_rel_path TEXT NOT NULL,
  trajectory_rel_path TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS turns (
  turn_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  seq INTEGER NOT NULL,
  user_message TEXT NOT NULL,
  assistant_message TEXT,
  memory_sha_before TEXT,
  memory_sha_after TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_turns_run_seq ON turns(run_id, seq);
CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
