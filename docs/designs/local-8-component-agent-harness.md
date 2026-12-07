# Local-First 8-Component Agent Harness & Workbench

*   **Author:** Westbrook Johnson
*   **Status:** Proposed
*   **Date:** 2026-12-07

--------------------------------------------------------------------------------

## Overview

This project designs and builds a local-first agent harness and client-rendered web workbench centered on the eight runtime components defined by [google-research/harness2](https://github.com/google-research/harness2/tree/6868817518876de8fd170c6a8354daca273b6191): `system_prompt`, `guardrails`, `memory`, `tool_guidance`, `subagents`, `skills`, `scripts`, and `plugins`.

The workbench runs locally against Ollama (using `/api/chat` native tool calling with local tool-capable models such as Qwen 4 or Inkling 2 Mini once installed), versions all eight components as immutable snapshots in SQLite, materializes each run into an isolated directory tree on disk matching `harness2`'s `OPENCODE_SURFACE` layout, and records every turn as an append-only JSONL trajectory. The browser interface is built with Lit, the `@en-reve/*` web-component design system, and `signal-polyfill` state. It pairs a live chat pane with an eight-component turn inspector that supports inline component editing, per-component enable/disable (ablation) toggles, "Fork snapshot & replay prompt", and historical run switching—structured with run-scoped state so two run views can later mount side by side.

## The Problem

Most agent frameworks either hide how `system_prompt`, `guardrails`, `memory`, `tool_guidance`, `subagents`, `skills`, `scripts`, and `plugins` interact behind opaque runtime layers, or emit raw log dumps that make it hard to tell which component caused a given model behavior. When running smaller local models through Ollama—where context windows are tight and native tool calling is sensitive to prompt structure—that opacity prevents a developer from observing each component's exact effect on prompt assembly, tool calls, and model output.

At the same time, treating a learning harness as throwaway code creates a second problem: once a developer understands the eight components and wants to harden or refine them automatically with `google-research/harness2` (whose Propose–Probe–Compose loop proposes edits to a harness tree, probes candidate runs on the same task, and composes behavioral improvements), a harness whose files, state, and trajectory logs do not match the `c1..c8` surface contract requires refactoring to match the `c1..c8` layout and trajectory schema.

This design addresses both problems by pairing live per-component inspection and single-component iteration (editing, ablation toggling, and fork-and-replay) in a local web workbench with SQLite snapshot versioning, `OPENCODE_SURFACE` disk materialization, and versioned JSONL trajectory logs so `harness2` can attach later as a `Substrate` (the adapter interface `harness2` uses to stage, execute, and read trajectories from an agent framework).

## Goals

*   **Make all eight harness components observable per step and per turn:** Show in the web inspector what each component (`system_prompt`, `guardrails`, `memory`, `tool_guidance`, `subagents`, `skills`, `scripts`, `plugins`) contributed to context assembly, progressive-disclosure offers vs. invocations, tool execution, middleware transforms/vetoes, and token consumption.
*   **Support interactive single-component iteration inside the workbench:** Allow the user to inspect graduated starter snapshots (`L0` through `L4`), edit any component inline, toggle a component off (ablation), fork a new immutable snapshot, replay the same prompt, view a compact per-card delta against the parent run, and switch between historical runs.
*   **Version harness snapshots reproducibly in SQLite:** Store immutable component revisions and harness snapshots in SQLite so every run is tied to an exact `snapshot_id`, keeping intentional harness configuration snapshots separate from runtime `LongTermMEMORY.md` state mutations.
*   **Stay structurally compatible with `google-research/harness2`:** Materialize any SQLite snapshot atomically into an isolated per-run `OPENCODE_SURFACE` (`c1..c8`) directory tree on disk and emit versioned JSONL trajectory logs with end-to-end correlation IDs (`run_id`, `turn_id`, `step_id`, `parent_step_id`, `snapshot_id`).
*   **Enforce explicit local Ollama resource bounds:** Use Ollama's native `/api/chat` tool-calling API behind a narrow `ModelClient` boundary with explicit `num_ctx`, deterministic per-component token budgets, progressive disclosure for `subagents`/`skills`/`scripts`, bounded tool-call repair and global step caps, and run cancellation via `AbortController`.
*   **Keep execution and storage boundaries swappable:** Isolate `scripts` behind an async, transport-agnostic `ScriptRunner` (`LocalScriptRunner` in v1, Docker sandbox later), `memory` behind an async `MemoryStore` (delimited `LongTermMEMORY.md` in v1, indexed FTS5/embedding store later), and `plugins` in short-lived per-run `worker_threads` workers.
*   **Build run-scoped reusable UI components:** Construct the chat, inspector, and run-switching UI from keyboard-accessible Lit/`en-reve` web components bound to injected `signal-polyfill` stores so multiple `<harness-run-view>` instances can mount simultaneously with isolated state.
*   **Keep configuration container-ready while developing locally:** Drive paths and endpoints from environment variables (`PORT`, `DATA_DIR`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX`, `MODEL_CLIENT_MODE`) with relative persisted paths.

## Non-Goals

*   **Lit SSR and Declarative Shadow DOM (v1):** Excluded to reduce v1 server complexity for a local developer workbench (documented v1 exception to workspace conventions in [AGENTS.md](../../AGENTS.md)).
*   **Netlify serverless backend:** Excluded because serverless functions lack persistent local disk/SQLite state, long-running streaming tool loops, and local subprocess execution (documented v1 exception to [AGENTS.md](../../AGENTS.md); a single containerized Node service is the deployment direction).
*   **Full `google-research/harness2` Python `Substrate` execution (v1):** The harness matches the `OPENCODE_SURFACE` layout and trajectory structure, but wiring the Python `Substrate` runner and Propose–Probe–Compose loop is deferred past v1.
*   **Docker-based `scripts` sandboxing and multi-stage `Dockerfile` (v1):** The `ScriptRunner` interface and env-driven config prepare for containerization, but v1 ships only `LocalScriptRunner` and runs directly on the host.
*   **Indexed, FTS5, or vector/embedding `memory` storage (v1):** The `MemoryStore` interface prepares for future indexing, but v1 ships only the plain `LongTermMEMORY.md` backend.
*   **Multi-pane side-by-side comparison editor and visual diff UI (v1):** Single-component inline editing, ablation toggling, fork-and-replay delta badges, and historical run switching are in v1; mounting two `<harness-run-view>` panes side by side with full visual diffing is deferred past v1.
*   **Fallback structured-output parsers or remote multi-provider LLM routing (v1):** v1 targets local Ollama native tool calling only and surfaces raw tool-call and schema failures directly in the inspector.
*   **Multi-user authentication, cloud databases, or external agent benchmark suites:** Single-user local development only in v1.

## Open Questions

*   **Question 1 (Baseline local Ollama model tag):** Confirm the exact installed Ollama tag (e.g., for Qwen 4 or Inkling 2 Mini) to place in local `.env` when running the manual live smoke test; `OLLAMA_MODEL` is required at startup unless `MODEL_CLIENT_MODE=stub`.
*   **Question 2 (`@en-reve/*` tarball acquisition):** Removing `vendor/` from `.gitignore` unblocks committing vendored `.tgz` tarballs under `vendor/en-reve/`, and `package.json` will consume those four tarballs (`tokens`, `styles`, `primitives`, `elements`). Before `npm install` runs in Phase 1, the four `.tgz` tarballs must be packed from `Westbrook/en-reve` into `vendor/en-reve/`.

## Critical User Journeys (CUJs)

### CUJ 1: Stepping Through Graduated Baselines and Inspecting All Eight Components

*   **Given**: The local Node harness server is running, Ollama is reachable with a configured tool-capable model (or `MODEL_CLIENT_MODE=stub` for automated tests), SQLite is seeded on first boot with the graduated baseline ladder (`L0` through `L4`), and the user opens the Lit/`en-reve` web workbench.
*   **When**: The user selects a baseline snapshot (for example `L4: Full 8-Component Harness`) and sends a starter prompt in the live chat pane that triggers context assembly, a `load_skill` or `run_script` call, a `write_memory` update, a `run_subagent` delegation, and `plugin` lifecycle hooks.
*   **Then**: The server atomically materializes the active snapshot into an isolated per-run `OPENCODE_SURFACE` directory, executes the bounded turn loop, streams delta events over SSE to the browser, and appends versioned records to the run's `trajectory.jsonl`. The chat pane renders the assistant response while the eight-component inspector displays each component's role summary, active/idle/disabled state, per-step prompt segments, offered vs. invoked entries, token share (estimated and actual `prompt_eval_count`), and Ollama timing metrics.

### CUJ 2: Editing or Ablating a Single Component and Replaying a Turn

*   **Given**: The user has completed Run `R1` against snapshot `S1` and wants to observe how modifying or disabling one component (for example, tightening `guardrails.md`, disabling `tool_guidance.md`, or editing a `plugin` veto rule) changes agent behavior.
*   **When**: The user edits that component inline or toggles it off on its `<harness-component-card>` and clicks **Fork snapshot & replay prompt** (or explicitly saves a modified `LongTermMEMORY.md` as a new snapshot).
*   **Then**: `S1` and `R1`'s trajectory remain unmodified in SQLite and on disk; the server creates immutable child snapshot `S2`, starts Run `R2` in its own isolated directory with a fresh `worker_threads` plugin worker, replays the user prompt, shows compact per-card delta indicators against `R1`, and lets the user switch between `R2` and `R1` in `<harness-run-switcher>`.

### CUJ 3: Surfacing Local-Model Context Limits and Tool-Call Failures

*   **Given**: A local Ollama model runs with a finite `num_ctx` (or a user-supplied tighter per-run override via `POST /api/runs`) and produces a malformed tool call, a repeated tool-call loop, or context pressure from conversation history and `LongTermMEMORY.md`.
*   **When**: The harness assembles the turn or validates the model's tool-call output.
*   **Then**: Pre-flight budgeting protects `system_prompt` and `guardrails` from silent truncation by enforcing per-component caps (failing fast if pinned components exceed available context) and logging `budget_truncated` events; invalid tool calls pass through schema validation with a bounded repair cap and dual attribution (`tool_guidance` + target component); runaway loops halt at the global step ceiling, turn timeout, or user cancellation (`AbortController`); and every fault, token count, and `done_reason` is recorded in `trajectory.jsonl` and highlighted in the inspector.

### CUJ 4: Producing a `harness2`-Compatible Workspace and Trajectory

*   **Given**: One or more runs have completed against SQLite-versioned snapshots.
*   **When**: A developer or future `harness2` Python `Substrate` inspects a run's materialized workspace and trajectory output.
*   **Then**: `runs/<run_id>/tree/` matches the pinned `OPENCODE_SURFACE` layout, runtime mutations (`LongTermMEMORY.md` edits and script outputs) are stored separately in `runs/<run_id>/delta/` with pre/post SHA-256 hashes recorded on the turn and trajectory, and `trajectory.jsonl` conforms to the documented versioned schema with secret redaction applied.

## Technical Plan (Architecture)

### High-Level System Architecture

The application runs as a single Node.js TypeScript service (`node:http`) paired with a client-rendered Lit/`en-reve` frontend (served by Vite in development and static assets from the Node server in production builds). All persisted state lives under a single configurable `DATA_DIR`.

```text
+-----------------------------------------------------------------------+
| Browser (Client-Rendered Lit + en-reve + signal-polyfill)             |
|  <harness-workbench>                                                  |
|    |-- <harness-snapshot-selector> (select L0..L4 or forked snapshot) |
|    |-- <harness-run-switcher>      (switch between historical runs)   |
|    +-- <harness-run-view> (injected RunStore, no module singletons)   |
|         |-- <harness-chat-pane>      (chat, starter prompts, cancel)  |
|         +-- <harness-inspector-pane> (8 <harness-component-card>s:    |
|               role summary, per-step attribution, inline edit,        |
|               ablation toggle, fork-and-replay, save-memory action)   |
+-------------------------+-----------------------+---------------------+
                          | REST (snapshots,      ^ SSE (/api/runs/:id/events)
                          | runs, turns, cancel)  | compact deltas + seq
                          v                       |
+-----------------------------------------------------------------------+
| Node.js Harness Server (node:http, /healthz, /readyz)                 |
|                                                                       |
|  +------------------+    +------------------------+                   |
|  | SnapshotStore    |--->| Harness2Materialiser   |                   |
|  | (SQLite WAL +    |    | (pinned OPENCODE_      |                   |
|  |  PRAGMA user_ver |    |  SURFACE -> atomic RO  |                   |
|  |  + runs/turns)   |    |  runs/<run_id>/tree)   |                   |
|  +------------------+    +-----------+------------+                   |
|                                      v                                |
|  +------------------------------------------------------------+       |
|  | TurnEngine (immutable TurnEnvelope + per-component budgets)|       |
|  |  |-- PluginWorkerHost (worker_threads + strip-types, c8)   |       |
|  |  |-- MemoryStore      (async; v1 MarkdownMemoryStore, c3)  |       |
|  |  |-- ScriptRunner     (async; v1 LocalScriptRunner, c7)    |       |
|  |  |-- SubagentRunner   (child TurnEnvelope + inheritance)   |       |
|  |  +-- ActiveRunGuard   (in-flight serialization + Abort)    |       |
|  +------------------+------------------------------+----------+       |
|                     |                              |                  |
|                     v                              v                  |
|          +--------------------+         +---------------------+       |
|          | ModelClient        |         | TrajectoryLogger    |       |
|          | (OllamaModelClient |         | (secret redactor -> |       |
|          |  | StubModelClient)|         |  append-only JSONL) |       |
|          +---------+----------+         +----------+----------+       |
+--------------------|-------------------------------|------------------+
                     v                               v
           Local Ollama Server               DATA_DIR on Disk
         (OLLAMA_BASE_URL, /api/chat)     harness.db | runs/<run_id>/
```

### Component Model & Pinned `harness2` Surface Mapping

Internal storage, runtime modules, and UI components are keyed by stable internal names. Mapping to the `c1..c8` directory layout is isolated inside `Harness2Materialiser`, pinned to `google-research/harness2` `OPENCODE_SURFACE` at commit `6868817518876de8fd170c6a8354daca273b6191`:

| Slot | Internal Key | `OPENCODE_SURFACE` Path | Runtime Role | Capability Unlocked / When to Use | Inspector Attribution |
| --- | --- | --- | --- | --- | --- |
| `c1` | `system_prompt` | `systemprompt.md` | Always-on base role and task framing | Defines baseline identity, tone, and high-level objective across every turn | Injected segment, token share, truncation flag, active/disabled badge |
| `c2` | `guardrails` | `guardrails.md` | Always-on prompt-level constraints, refusal rules, and skill-trigger lines | Soft behavioral boundaries and trigger hints (e.g., "When X, load skill Y") that steer the model without code; deterministic vetoes belong to `c8` | Injected segment, token share, truncation flag, active/disabled badge |
| `c3` | `memory` | `LongTermMEMORY.md` | Always-on persistent facts loaded via `MemoryStore` | Carries user/task facts across turns via `read_memory`/`write_memory` without hardcoding them in `c1` | Pre/post turn SHA-256, injected tokens, `read_memory`/`write_memory` diffs, "Save as snapshot" button |
| `c4` | `tool_guidance` | `tool_descriptions/tool_guidance.md` | Always-on instructions on when and how to call tools | Reduces tool-selection and argument mistakes on smaller local models | Injected segment, token share, dual-tagged tool-call validation & repair events |
| `c5` | `subagents` | `sub_agents/<name>/AGENT.md` | On-demand delegated roles (`mode: subagent`, `description:`) via `run_subagent` | Isolates focused subtasks in a fresh context window so intermediate reasoning does not bloat the parent turn | Offered index vs. invoked subagents, child `step_id` tree, child token/timing totals |
| `c6` | `skills` | `skills/<name>/SKILL.md` (+ optional `skills/<name>/scripts/*`) | On-demand reusable workflows (`name:`, `description:`) via `load_skill` | Keeps specialized procedures out of context until needed (progressive disclosure) | Offered index vs. loaded skills, per-step injected body tokens |
| `c7` | `scripts` | `scripts/<name>.py` | Executable Python helpers invoked via `run_script` through `ScriptRunner` | Offloads exact computation, parsing, or file transforms from LLM generation to executable code | Offered vs. invoked scripts, args, exit code, duration, capped stdout/stderr, `runnerType` |
| `c8` | `plugins` | `plugin/<name>.ts` | Middleware hooks inside the tool loop (`worker_threads` per run) | The only layer that enforces deterministic rules, transforms, or vetoes the model cannot skip | Hook name, execution order, duration, envelope transform or veto reason, worker errors |

### Storage, Versioning & Atomic Materialization

SQLite (`DATA_DIR/harness.db`, opened with `better-sqlite3`, `journal_mode = WAL`, `foreign_keys = ON`, and `busy_timeout = 5000`) is the single authoritative store for snapshots, runs, and turns. Because `better-sqlite3` runs synchronously on Node's single main thread, standard synchronous transactions are used without an extra application-level write queue.

*   **Schema migrations:** Managed with SQLite `PRAGMA user_version` and versioned SQL files under `src/server/storage/migrations/`. Startup fails closed if `PRAGMA user_version` is newer than the highest migration bundled in the binary.
*   **Tables:**
    *   `component_blobs (sha256 TEXT PRIMARY KEY, content BLOB NOT NULL, byte_length INTEGER NOT NULL, created_at TEXT NOT NULL)`: Content-addressed immutable file payloads.
    *   `snapshots (snapshot_id TEXT PRIMARY KEY, parent_snapshot_id TEXT, name TEXT NOT NULL, description TEXT NOT NULL, manifest_json TEXT NOT NULL, disabled_components_json TEXT NOT NULL, surface_version TEXT NOT NULL, is_seed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`: Immutable manifest mapping each of the eight internal keys to `{ relPath, sha256 }[]`, plus any components disabled via ablation toggles.
    *   `runs (run_id TEXT PRIMARY KEY, parent_run_id TEXT, snapshot_id TEXT NOT NULL, model_tag TEXT NOT NULL, config_json TEXT NOT NULL, status TEXT NOT NULL, tree_rel_path TEXT NOT NULL, delta_rel_path TEXT NOT NULL, trajectory_rel_path TEXT NOT NULL, created_at TEXT NOT NULL, finished_at TEXT)`: Tracks each conversation run against one `snapshot_id` (optionally linked to `parent_run_id` when created via fork-and-replay), storing effective per-run budgets/caps in `config_json` and all disk paths relative to `DATA_DIR`.
    *   `turns (turn_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, seq INTEGER NOT NULL, user_message TEXT NOT NULL, assistant_message TEXT, memory_sha_before TEXT, memory_sha_after TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL, finished_at TEXT)`: Persists ordered conversation history per run (indexed on `(run_id, seq)`) so multi-turn context loads deterministically without rescanning JSONL logs.
*   **Graduated first-boot seeding:** When `snapshots` is empty on startup, `SnapshotStore` seeds five immutable baseline snapshots from `seed/`:
    *   `L0` (`seed/L0-system-prompt/`): `system_prompt` only.
    *   `L1` (`seed/L1-guardrails-guidance/`): `L0` + `guardrails` + `tool_guidance`.
    *   `L2` (`seed/L2-memory/`): `L1` + `memory` (`LongTermMEMORY.md`).
    *   `L3` (`seed/L3-skills-scripts/`): `L2` + `skills/release-notes/SKILL.md` + `scripts/word_stats.py`.
    *   `L4` (`seed/L4-full-harness/`): `L3` + `sub_agents/fact_checker/AGENT.md` + `plugin/block_secret_args.ts`.
*   **Atomic per-run materialization (`Harness2Materialiser`):**
    1.  Write the snapshot's enabled `OPENCODE_SURFACE` files directly from SQLite `component_blobs` into `DATA_DIR/runs/<run_id>/.staging/`, set read-only permissions on staged files, and atomically rename `.staging/` to `DATA_DIR/runs/<run_id>/tree/`.
    2.  Initialize writable `DATA_DIR/runs/<run_id>/delta/` containing the run's working `LongTermMEMORY.md` copy and `workspace/` subdirectory for script outputs.
    3.  Record `memory_sha_before` and `memory_sha_after` on each turn and in `trajectory.jsonl`. Runtime `LongTermMEMORY.md` edits stay scoped to `runs/<run_id>/delta/` and never auto-insert rows into `snapshots`; the user can explicitly click **Save current memory as snapshot** to promote `delta/LongTermMEMORY.md` into a new immutable child snapshot.

### Turn Assembly Envelope & Bounded Execution Loop

Every step of a turn builds an immutable `TurnEnvelope` rather than concatenating raw strings:

```text
Ordered EnvelopeSegment[] -> Budget & Truncation Pass -> Plugin beforeAssemble
  -> Ollama /api/chat Projection (explicit num_ctx + native tools)
  -> Schema Validation & Bounded Repair -> Plugin beforeToolCall
  -> Tool / Subagent / Script Dispatch -> Plugin afterToolCall
  -> Plugin afterModelResponse -> TrajectoryLogger + SSE Delta
```

*   **Segment structure & Ollama projection:** Each `EnvelopeSegment` carries `{ segmentId, stepId, component, snapshotId, relPath, operation: 'append' | 'replace' | 'filter' | 'tool-register', content, approxTokens, truncated }`. During projection to `/api/chat`, active `c1..c4` plus progressive-disclosure index segments project into one ordered `system` message (with clear section delimiters matching segment boundaries), followed by prior `turns` history (`user`/`assistant` messages) and the current turn's `user` and `tool` messages.
*   **Token budgets, `num_ctx` & per-run overrides:** Every Ollama `/api/chat` call passes `options.num_ctx` explicitly. Startup env vars set defaults and hard upper ceilings; `POST /api/runs` accepts optional per-run overrides (`num_ctx`, `max_tool_iterations`, `component_budgets`) clamped to those ceilings and saved in `runs.config_json`. Default budget allocation for `num_ctx = 8192`:
    *   Output generation reserve: `20%` (`1638` tokens)
    *   Tokenizer-drift safety buffer: `15%` (`1228` tokens)
    *   Native tool JSON schemas reserve: `10%` (`820` tokens)
    *   Pinned `c1` (`system_prompt`) + `c2` (`guardrails`): up to `15%` (`1228` tokens) — if pinned segments alone exceed available prompt budget, the turn fails fast with `budget_overflow` rather than silently truncating `system_prompt` or `guardrails`.
    *   Remaining `40%` (`3278` tokens): `c4` (`tool_guidance`, `8%`), `c3` (`memory`, `10%`), progressive-disclosure indexes (`c5`/`c6`/`c7`, `7%`), and conversation history + on-demand skill bodies (`15%`).
    *   `approxTokens` uses `Math.ceil(chars / 4)` pre-flight, and the inspector displays both `approxTokens` and Ollama's actual `prompt_eval_count` side by side so learners can see tokenizer drift directly.
*   **Progressive disclosure & built-in native tools:** `subagents`, `skills`, and `scripts` inject compact metadata lines (`name` + `description`, parsed by a strict `key: value` YAML frontmatter parser with no external YAML dependency) into the prompt by default. Full bodies execute or load via five built-in native tools:
    *   `read_memory({}) -> { entries: MemoryEntry[], rawMarkdown: string }`
    *   `write_memory({ mode: 'append' | 'replace', content: string, entryId?: string }) -> { entryId: string, sha256: string }`
    *   `load_skill({ name: string }) -> { name: string, body: string, scripts: string[] }`
    *   `run_script({ name: string, args?: string[], stdin?: string }) -> ScriptResult`
    *   `run_subagent({ name: string, task: string }) -> { output: string, stepId: string, tokensUsed: number }`
*   **Tool-call validation, loop caps & cancellation:** Tool arguments are validated against JSON schemas before execution. Invalid tool calls emit `tool_call_invalid` (dual-tagged with `tool_guidance` and the target tool's component) and return a structured error to the model up to `maxToolRepairRetries` (default `2` per step). Each turn enforces `maxToolIterations` (default `8`), a global cross-subagent ceiling `maxTotalStepsPerTurn` (default `16`), `maxSubagentDepth` (default `2`), and `turnTimeoutMs` (default `120000`). An `ActiveRunGuard` prevents overlapping in-flight turns on the same local Ollama host and wires an `AbortController` to `POST /api/runs/:id/cancel`.

### Execution Boundaries (`ScriptRunner`, `MemoryStore`, `SubagentRunner`, `PluginWorkerHost`)

*   **`ScriptRunner` (`c7`):** Async, value-oriented interface accepting `{ scriptRelPath, args, stdin, timeoutMs, maxOutputBytes, allowlistedEnv }` and returning `{ stdout, stderr, exitCode, timedOut, durationMs, runnerType, runnerVersion }`. v1 ships `LocalScriptRunner`, which resolves `scriptRelPath` strictly inside `runs/<run_id>/tree/scripts/` (rejecting path traversal), spawns `python3` with `shell: false` and `detached: true`, sets `cwd` to `runs/<run_id>/delta/workspace/`, restricts env to `['PATH', 'LANG', 'LC_ALL', 'TMPDIR']` plus explicit allowlist entries, caps stdout/stderr at `65536` bytes, and terminates the process group (`-pid`) on timeout or abort.
*   **`MemoryStore` (`c3`):** Async interface scoped to `(runId, turnId)`: `read()`, `append(content)`, `replace(entryId, content)`, `exportMarkdown()`, and `hash()`. v1 ships `MarkdownMemoryStore`, storing entries delimited by `<!-- entry:<uuidv4> <iso_timestamp> -->` in `runs/<run_id>/delta/LongTermMEMORY.md`. A future FTS5 or Ollama-embedding store implements the same interface and manages its own index internally.
*   **`SubagentRunner` (`c5`):** Parses `sub_agents/<name>/AGENT.md` frontmatter (`mode: subagent`, `description:`), constructs a fresh child `TurnEnvelope` linked via `parent_step_id`, shares the turn's global `maxTotalStepsPerTurn` budget and `AbortSignal`, and follows an explicit `c1..c8` inheritance matrix:
    *   `c1` (`system_prompt`): replaced by `AGENT.md` body.
    *   `c2` (`guardrails`): inherited from parent snapshot.
    *   `c3` (`memory`): read-only view of parent's current `LongTermMEMORY.md` (`write_memory` disabled inside child turns).
    *   `c4` (`tool_guidance`), `c6` (`skills`), `c7` (`scripts`): inherited from parent snapshot.
    *   `c5` (`subagents`): inherited only while `depth < maxSubagentDepth`.
    *   `c8` (`plugins`): `beforeToolCall` runs through the parent run's `PluginWorkerHost` in read-only/veto mode; child turns do not mutate parent envelope state.
*   **`PluginWorkerHost` (`c8`):** Spawns one short-lived Node `worker_threads` worker per run with `execArgv: ['--experimental-strip-types']` (loading erasable TypeScript directly from `runs/<run_id>/tree/plugin/*.ts` in lexicographical filename order without polluting the main server's ESM cache). Each plugin exports `export default { name, beforeAssemble?, beforeToolCall?, afterToolCall?, afterModelResponse? } satisfies HarnessPlugin`. Hooks receive structured-cloneable frozen inputs, execute under a per-hook timeout (default `2000ms`), and return `{ transform?: EnvelopeSegmentPatch[] } | { veto: true, reason: string } | void` (first veto short-circuits). Uncaught exceptions or timeouts terminate only the worker, log the stack trace to `trajectory.jsonl`, and fail the turn with a recorded `run_error` event.

### Trajectory Logging, Secret Redaction & HTTP/SSE API

*   **Versioned JSONL schema:** Each run writes `DATA_DIR/runs/<run_id>/trajectory.jsonl` with `{ schema_version: 1, seq, timestamp, run_id, turn_id, step_id, parent_step_id, snapshot_id, event_type, component, secondary_component?, payload }`. Event types are additive (`run_started`, `envelope_assembled`, `budget_truncated`, `budget_overflow`, `model_request`, `model_response`, `tool_call_invalid`, `tool_executed`, `plugin_hook`, `subagent_started`, `subagent_finished`, `memory_updated`, `run_finished`, `run_error`). Every `model_response` records `load_duration`, `prompt_eval_count`, `eval_count`, and `done_reason`; `envelope_assembled` records `offered` entries for `c5`/`c6`/`c7` so the inspector can contrast offered vs. invoked items per step.
*   **Direct JSONL reads, secret redaction & crash tolerance:** A deterministic redaction filter strips Bearer tokens, API keys, and `.env`-style credential assignments before persistence or SSE streaming. Trajectory reads parse `runs/<run_id>/trajectory.jsonl` directly (tolerating an incomplete trailing line after crashes) without maintaining a separate SQLite byte-offset table in v1.
*   **HTTP & SSE endpoints (`node:http`):**
    *   `GET /healthz` (`200` liveness) and `GET /readyz` (`200` when SQLite is writable and either `MODEL_CLIENT_MODE=stub` or Ollama is reachable with `OLLAMA_MODEL` present; `503` otherwise).
    *   `GET /api/snapshots` (`200`), `GET /api/snapshots/:id` (`200`/`404`), `POST /api/snapshots` (`201`: accepts `{ parentSnapshotId, name, description, edits: [{ component, relPath, content | null }], disabledComponents?: ComponentKey[] }`).
    *   `GET /api/runs` (`200`), `POST /api/runs` (`201`: accepts `{ snapshotId, parentRunId?, modelTag?, configOverrides? }`), `GET /api/runs/:id` (`200`: run metadata + turns + per-step attribution summary).
    *   `POST /api/runs/:id/turns` (`202`: accepts `{ message }`, starts turn execution), `POST /api/runs/:id/cancel` (`200`).
    *   `POST /api/runs/:id/save-memory-snapshot` (`201`: promotes `delta/LongTermMEMORY.md` into a new immutable child snapshot).
    *   `GET /api/runs/:id/events` (SSE stream emitting `id: <seq>`, `event: <event_type>`, `data: <json>`, `15s` comment heartbeat; supports `Last-Event-ID` and `?after_seq=N` catch-up replay).

### Web Workbench UI Architecture (Lit + `en-reve` + `signal-polyfill`)

*   **Component registration & styling:** Client-rendered Lit web components explicitly importing `@en-reve/elements/define/<name>.js` (verified against installed `public-api.json` and `custom-elements.json`—targeting `en-splitter`, `en-transcript`, `en-button`, `en-badge`, `en-card`, `en-disclosure`, `en-select`, `en-switch`, `en-textarea`, and `en-tabs`) and loading `@en-reve/tokens/default.css` through Vite's CSS pipeline.
*   **Run-scoped signal state:** All reactive state lives inside an instantiable `RunStore` class (`Signal.State`, `Signal.Computed`, `SignalArray`, `SignalMap`)—never module-level singletons. `<harness-workbench>` owns `<harness-snapshot-selector>` (grouped into Seed Ladder `L0..L4` and User Snapshots) and `<harness-run-switcher>` (historical runs), passing a `RunStore` instance into `<harness-run-view>`. `<harness-run-view>` composes `<harness-chat-pane>` (live transcript, canonical starter prompt chips for the active seed level, cancel button) and `<harness-inspector-pane>` (eight `<harness-component-card>` elements).
*   **In-workbench iteration on `<harness-component-card>`:** Each card displays:
    1.  Component name, `c1..c8` slot badge, and one-sentence role summary.
    2.  Turn/step status (`active`, `idle`, `disabled`), estimated vs. actual token share, offered vs. invoked entries (`c5`/`c6`/`c7`), and compact delta badges when the run has a `parent_run_id`.
    3.  Step-by-step expandable payload trace.
    4.  Inline **Enable/Disable (Ablation)** toggle, inline **Edit** drawer/textarea (supporting multi-file selection for `c5..c8`), a **Fork snapshot & replay prompt** button, and (on `c3`) a **Save current memory as snapshot** button.
*   **SSE delta handling:** The SSE client tracks monotonic `seq` numbers and requests `?after_seq=N` catch-up on any gap.

## Alternatives Considered

### Alternative A: Netlify Serverless Backend

*   **Pros:** Matches the default Netlify-first rule in `AGENTS.md` and requires no container configuration for simple web apps.
*   **Cons:** Serverless functions are stateless, enforce short execution timeouts, cannot keep a local SQLite WAL database or persistent `OPENCODE_SURFACE` workspace on disk, and cannot reach a local Ollama instance or execute local Python scripts.
*   **Reason for Rejection:** Long-running streaming tool loops, local Ollama access, SQLite snapshot versioning, and subprocess script execution conflict with stateless serverless functions. A single containerized Node service direction fits both local development and future deployment.

### Alternative B: Plain Files on Disk Only (No SQLite Versioning)

*   **Pros:** Eliminates SQLite schema migrations and materialization steps; edits on disk take effect immediately.
*   **Cons:** Provides no atomic multi-file snapshot manifests, no queryable run-to-snapshot lineage, and allows concurrent runs or manual edits to mutate active workspaces mid-turn.
*   **Reason for Rejection:** Versionability of the eight components and reproducible run history are explicit v1 requirements.

### Alternative C: Fallback Structured-Output Parser for Local Models

*   **Pros:** Could allow models without Ollama native tool-calling templates to emit tool invocations via XML tags or JSON blocks inside plain text.
*   **Cons:** Adds a second parsing and prompt-formatting pipeline over the same underlying model reliability issues, can mask broken chat templates instead of surfacing them, and diverges from standard `/api/chat` tool-call telemetry.
*   **Reason for Rejection:** Native Ollama `/api/chat` tool calling paired with schema validation, bounded repair, and transparent error reporting in the inspector is simpler and avoids hiding model or template issues.

### Alternative D: Containerizing `plugins` (`c8`) in v1

*   **Pros:** Provides OS-level process, filesystem, and network isolation for middleware hooks.
*   **Cons:** Turns fast per-turn in-loop hooks (`beforeAssemble`, `beforeToolCall`, etc.) into cross-container RPC with serialization latency, container lifecycle overhead, and harder stack-trace debugging.
*   **Reason for Rejection:** Short-lived per-run `worker_threads` workers avoid cross-container RPC and container startup overhead while solving ESM cache invalidation, containing worker crashes, and preserving standard Node stack traces for local v1 middleware.

### Alternative E: Indexed / FTS5 / Embedding `memory` Store in v1

*   **Pros:** Scales to large memory sets beyond a single context window via semantic or full-text retrieval.
*   **Cons:** Adds embedding/indexing plumbing and makes it harder to distinguish retrieval misses from prompt-construction issues when learning how the eight components interact.
*   **Reason for Rejection:** Starting with a plain delimited `LongTermMEMORY.md` file behind an async `MemoryStore` interface keeps v1 transparent and human-inspectable while preserving an upgrade path to FTS5 or embeddings later.

### Alternative F: Lit SSR + Declarative Shadow DOM in v1

*   **Pros:** Aligns with the default SSR rule in `AGENTS.md` and improves initial first-paint HTML delivery.
*   **Cons:** Adds server-side rendering, hydration debugging, and `@en-reve/ssr` setup overhead to a local single-user developer workbench.
*   **Reason for Rejection:** Client-rendered Lit/`en-reve` reduces v1 server complexity while keeping components free of top-level `window`/`document` access so SSR can be added later.

### Alternative G: `CODEX_SURFACE` Layout Instead of `OPENCODE_SURFACE`

*   **Pros:** Uses a single `AGENTS.md` always-on file and declarative `.codex/hooks.json` command hooks.
*   **Cons:** Collapses `system_prompt`, `guardrails`, `memory`, and `tool_guidance` into one file (reducing per-component separation in the materialized tree) and replaces TypeScript `plugin/<name>.ts` middleware with shell-command hooks.
*   **Reason for Rejection:** `OPENCODE_SURFACE` preserves all four always-on files separately and matches TypeScript `plugin/<name>.ts` middleware 1:1.

### Alternative H: Two-Milestone Staged Execution Depth in v1

*   **Pros:** Reaches the first working chat + inspector loop earlier by deferring `scripts`, `subagents`, and `plugins` to a second milestone.
*   **Cons:** Leaves three of the eight inspector slots inactive during Milestone 1 and risks interface churn once real subprocesses, child turns, and worker threads are wired in.
*   **Reason for Rejection:** v1 ships all eight component executors across five incremental build phases and exposes a graduated seed ladder (`L0..L4`) so users can study components incrementally while having the complete runtime available.

## Risks & Mitigations

*   **Local Trusted-Code Boundary for `c7` (`LocalScriptRunner`) and `c8` (`PluginWorkerHost`):** Neither `cwd`/env stripping for Python scripts nor Node `worker_threads` provides OS filesystem or network isolation; user-authored scripts or plugins can still access host files or `DATA_DIR/harness.db`. *Mitigation:* Document v1 explicitly as a local-developer trusted-code workbench (do not execute untrusted or automated `harness2`-generated code without first swapping in a Docker `ScriptRunner` and sandboxed plugin boundary).
*   **Local Model VRAM, Context Truncation & Tool-Call Loops:** Small local Ollama models can overflow VRAM, miscount tokens relative to `Math.ceil(chars / 4)`, or loop on malformed tool calls. *Mitigation:* Enforce explicit `num_ctx`, reserve a 15% drift buffer and 20% output reserve, fail fast on pinned-component overflow, display both `approxTokens` and actual `prompt_eval_count`, and bound execution with `maxToolRepairRetries`, `maxToolIterations`, `maxTotalStepsPerTurn`, `turnTimeoutMs`, and `AbortController` cancellation.
*   **Secret Redaction False Negatives:** Regex-based redaction catches common Bearer tokens, API keys, and `.env` assignments, but cannot guarantee catching arbitrary custom secrets echoed by a script. *Mitigation:* Strip host env vars in `LocalScriptRunner` by default (`PATH`, `LANG`, `LC_ALL`, `TMPDIR` only) so secrets are not exposed to child processes in the first place.
*   **Unbounded Local Disk Growth:** Keeping `runs/<run_id>/tree/` and `trajectory.jsonl` indefinitely grows `DATA_DIR` over many experiments. *Mitigation:* Keep all artifacts under a single `DATA_DIR` (ignored by git) and add manual cleanup instructions in `README.md`; add automated GC only if local disk usage becomes measurable.

## Non-Functional Requirements

*   **Local Process Hygiene:** `LocalScriptRunner` rejects path traversal outside `runs/<run_id>/tree/scripts/`, executes `python3` with `shell: false`, locks `cwd` to `runs/<run_id>/delta/workspace/`, restricts env vars to the allowlist, enforces `65536`-byte stdout/stderr caps, and terminates the process group on timeout or cancellation. `PluginWorkerHost` terminates per-run workers on run completion, cancellation, or error.
*   **Data Integrity:** SQLite runs in WAL mode with `foreign_keys = ON`, `busy_timeout = 5000`, and fail-closed `PRAGMA user_version` checks. Materialization uses stage-and-rename atomicity, and trajectory readers tolerate truncated trailing JSONL lines after crashes.
*   **Accessibility & Browser Hygiene:** All Lit/`en-reve` UI components must be keyboard-navigable with proper ARIA roles/labels and avoid top-level `window`/`document` access at module evaluation time so Lit SSR remains addable later.

## Additional Resources

*   [concepts_brief.md](../../concepts_brief.md) — Brainstorm brief and 7-lens Goldfish synthesis.
*   [AGENTS.md](../../AGENTS.md) — Workspace conventions.
*   [google-research/harness2 (commit `68688175`)](https://github.com/google-research/harness2/tree/6868817518876de8fd170c6a8354daca273b6191) — `harness2/core/tree.py`, `harness2/substrate/base.py`, and `harness2/substrate/opencode.py`.

## Future Improvements

*   **Side-by-side comparison editor:** Mount two `<harness-run-view>` instances against independent `RunStore`s with full multi-run visual diffing.
*   **`google-research/harness2` Python `Substrate` adapter:** Implement `surface()`, `materialise()`, `execute()`, `read_trajectory()`, and `preflight()` against this server's snapshot and JSONL trajectory contracts.
*   **Docker `ScriptRunner` backend & multi-stage `Dockerfile`:** Swap in a containerized runner (`--network=none`, ephemeral workspace bind mount) and container image before enabling automated `harness2` script edits or remote deployment.
*   **Indexed `MemoryStore` backend:** Add an SQLite FTS5 or Ollama-embedding implementation behind `MemoryStore` with a `search_memory` tool.
*   **Lit SSR + Declarative Shadow DOM:** Re-enable `@en-reve/ssr` once multi-user or hosted deployment requires server-rendered HTML.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

Work is partitioned into five sequential vertical-slice phases. Each phase leaves the repository buildable and passing its listed verification checkpoint before moving to the next phase.

### Phase 1: Repository Tooling, Config, Shared Contracts & SQLite Storage

*Prerequisite:* Pack the four `@en-reve/*` tarballs (`tokens`, `styles`, `primitives`, `elements`) from `Westbrook/en-reve` into `vendor/en-reve/` (`@en-reve/ssr` is excluded for v1).

#### 1. `.gitignore` (Modify)
*   **Type / Scope**: Git Ignore Rules
*   **Proposed Changes**: Remove `vendor/` so `vendor/en-reve/*.tgz` tarballs can be tracked, and add `data/` so local SQLite databases, run workspaces, and trajectories remain untracked.

#### 2. `package.json` (Modify)
*   **Type / Scope**: Package & Script Configuration
*   **Proposed Changes**: Remove stale `"main": "index.js"`. Add dependencies (`better-sqlite3`, `ollama`, `lit`, `signal-polyfill`, `signal-utils`, `@en-reve/tokens`, `@en-reve/styles`, `@en-reve/primitives`, `@en-reve/elements` installed from `file:vendor/en-reve/*.tgz`) and devDependencies (`typescript`, `@types/node`, `@types/better-sqlite3`, `tsx`, `concurrently`, `vite`, `vitest`, `@playwright/test`, `@axe-core/playwright`, `@biomejs/biome`). Define scripts: `dev` (`concurrently "tsx watch src/server/index.ts" "vite"`), `build` (`tsc -p tsconfig.server.json && vite build`), `start` (`node dist/server/index.js`), `typecheck` (`tsc -p tsconfig.server.json --noEmit && tsc -p tsconfig.web.json --noEmit`), `lint` (`biome check .`), `test:unit` (`vitest run`), `test:e2e` (`playwright test`), `verify` (`npm run typecheck && npm run lint && npm run test:unit && npm run build && npm run test:e2e`), and `test` (`npm run verify`).

#### 3. `tsconfig.json` (Create), `tsconfig.server.json` (Create), `tsconfig.web.json` (Create), `biome.json` (Create), `vite.config.ts` (Create), `playwright.config.ts` (Create)
*   **Type / Scope**: Build, Typecheck, Lint & Test Configuration
*   **Proposed Changes**: Configure TypeScript `strict: true`, `noUnusedLocals`, `noUnusedParameters`, ESM resolution, and zero `any`. Split server (`src/server`, `src/shared`) and web (`src/web`, `src/shared`) compilation targets. Configure Biome exclusively for formatting and linting. Configure Vite to proxy `/api`, `/healthz`, and `/readyz` to `http://localhost:3000`. Configure Playwright to start the built server with `MODEL_CLIENT_MODE=stub` against a temporary `DATA_DIR`.

#### 4. `.env.example` (Create) and `README.md` (Create)
*   **Type / Scope**: Environment Template & Documentation
*   **Proposed Changes**: Document essential startup variables in `.env.example` (`PORT`, `DATA_DIR`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX`, `MODEL_CLIENT_MODE`). Document architecture, the eight components, graduated `L0..L4` starter walkthrough prompts, `@en-reve/*` tarball setup, `npm run verify`, and the v1 `AGENTS.md` exceptions in `README.md`.

#### 5. `src/shared/types.ts` (Create)
*   **Type / Scope**: Shared Domain Contracts (Server + Browser)
*   **Proposed Changes**: Define `ComponentKey`, `SnapshotManifest`, `SnapshotRecord`, `RunRecord`, `RunConfigOverrides`, `TurnRecord`, `EnvelopeSegment`, `TurnEnvelope`, `HarnessPlugin` and hook input/output types (`beforeAssemble`, `beforeToolCall`, `afterToolCall`, `afterModelResponse`), `TrajectoryEvent` (`schema_version: 1` discriminated union with per-event payload types), `OllamaMetrics`, and REST/SSE DTOs.

#### 6. `src/server/config.ts` (Create)
*   **Type / Scope**: Server Configuration Loader
*   **Proposed Changes**: Parse and validate env vars into immutable `ServerConfig` defaults and hard upper ceilings (`PORT=3000`, `DATA_DIR=./data`, `OLLAMA_BASE_URL=http://localhost:11434`, `OLLAMA_MODEL` required unless `MODEL_CLIENT_MODE=stub`, `OLLAMA_NUM_CTX=8192`, `MODEL_CLIENT_MODE=ollama|stub`, plus bounded runtime ceilings for iterations, depth, timeouts, and script output bytes).

#### 7. `src/server/storage/db.ts` (Create) and `src/server/storage/migrations/001_initial.sql` (Create)
*   **Type / Scope**: SQLite Storage Engine & Initial Schema
*   **Proposed Changes**: Open `DATA_DIR/harness.db` via `better-sqlite3` (`journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`), apply migrations via `PRAGMA user_version`, and fail closed if the DB version exceeds supported migrations. Define `component_blobs`, `snapshots`, `runs`, `turns`, and secondary index `idx_turns_run_seq ON turns(run_id, seq)` in `001_initial.sql`.

#### 8. `src/server/storage/snapshot-store.ts` (Create)
*   **Type / Scope**: Versioned Snapshot, Run & Turn Store
*   **Proposed Changes**: Implement content-addressed `putBlob`/`getBlob`, `createSnapshot`, `getSnapshot`, `listSnapshots`, `createRun`, `getRun`, `listRuns`, `createTurn`, `updateTurn`, `listTurns`, and `seedLadderIfEmpty`.

#### 9. `tests/unit/storage.test.ts` (Create)
*   **Type / Scope**: Phase 1 Unit Tests
*   **Proposed Changes**: Test `PRAGMA user_version` migrations, fail-closed newer-version detection, content-addressed `component_blobs`, snapshot creation/immutability, `runs` + `turns` persistence, and `ServerConfig` validation.

*Phase 1 Checkpoint:* `npm run typecheck && npm run lint && npx vitest run tests/unit/storage.test.ts`

---

### Phase 2: Materializer, Trajectory Logger, Model Clients & Turn Envelope

#### 10. `src/server/materialiser/harness2-materialiser.ts` (Create)
*   **Type / Scope**: `OPENCODE_SURFACE` Disk Materializer
*   **Proposed Changes**: Pin `c1..c8` paths to `google-research/harness2` `OPENCODE_SURFACE` (`6868817518876de8fd170c6a8354daca273b6191`). Implement `materialiseRun(snapshot, runId)`: write enabled snapshot blobs from SQLite into `DATA_DIR/runs/<run_id>/.staging/`, set read-only permissions, atomically rename to `runs/<run_id>/tree/`, and initialize writable `runs/<run_id>/delta/` (`LongTermMEMORY.md` copy + `workspace/`).

#### 11. `src/server/telemetry/redactor.ts` (Create) and `src/server/telemetry/trajectory-logger.ts` (Create)
*   **Type / Scope**: Secret Redaction & Versioned JSONL Logger
*   **Proposed Changes**: Implement deterministic secret redaction (Bearer tokens, API keys, `.env`-style assignments) applied before every write or SSE emit. Implement `TrajectoryLogger` (`append`, `readAll`, `readAfterSeq`, `subscribe`) writing append-only JSONL to `runs/<run_id>/trajectory.jsonl` and tolerating a truncated trailing line on recovery.

#### 12. `src/server/model/model-client.ts` (Create), `src/server/model/stub-model-client.ts` (Create), and `src/server/model/active-run-guard.ts` (Create)
*   **Type / Scope**: Ollama Adapter, Deterministic Test Stub & Run Guard
*   **Proposed Changes**: Define `ModelClient` (`chat`, `preflight`) and `OllamaModelClient` using the `ollama` JS SDK targeting `/api/chat` with explicit `options.num_ctx`, native tools, `AbortSignal`, and Ollama metrics extraction. Implement `StubModelClient` (active when `MODEL_CLIENT_MODE=stub`) with deterministic scripted responses keyed by prompt for CUJs 1–3 (triggering skills, scripts, memory writes, subagents, plugin vetoes, malformed tool calls, and budget truncation). Implement `ActiveRunGuard` to prevent overlapping local runs and wire `AbortController`.

#### 13. `src/server/runtime/envelope.ts` (Create) and `src/server/runtime/frontmatter.ts` (Create)
*   **Type / Scope**: Turn Assembly Envelope & Strict Frontmatter Parser
*   **Proposed Changes**: Build immutable `TurnEnvelope` with ordered `EnvelopeSegment`s, deterministic per-component token budgets (20% output reserve, 15% drift buffer, 10% tool-schema reserve, pinned `c1`/`c2` overflow fail-fast), `Math.ceil(chars / 4)` estimation, progressive-disclosure metadata indexes for `c5`/`c6`/`c7`, and projection to `ModelClient` messages. Implement strict `key: value` YAML frontmatter parsing for `SKILL.md` and `AGENT.md`.

#### 14. `tests/unit/materialiser.test.ts` (Create), `tests/unit/trajectory.test.ts` (Create), and `tests/unit/envelope.test.ts` (Create)
*   **Type / Scope**: Phase 2 Unit Tests
*   **Proposed Changes**: Test atomic stage-and-rename materialization and disabled-component omission, secret redaction and truncated-tail JSONL recovery, and token-budget truncation + pinned-component `budget_overflow`.

*Phase 2 Checkpoint:* `npm run typecheck && npm run lint && npx vitest run tests/unit/storage.test.ts tests/unit/materialiser.test.ts tests/unit/trajectory.test.ts tests/unit/envelope.test.ts`

---

### Phase 3: Component Executors (`c3`, `c5`, `c7`, `c8`), `TurnEngine` & Graduated Seed (`L0..L4`)

#### 15. `src/server/runtime/memory-store.ts` (Create)
*   **Type / Scope**: Async `MemoryStore` & `MarkdownMemoryStore` (`c3`)
*   **Proposed Changes**: Implement async `MemoryStore` (`read`, `append`, `replace`, `exportMarkdown`, `hash`) backed by UUIDv4-delimited entries in `runs/<run_id>/delta/LongTermMEMORY.md`.

#### 16. `src/server/runtime/script-runner.ts` (Create)
*   **Type / Scope**: Async `ScriptRunner` & `LocalScriptRunner` (`c7`)
*   **Proposed Changes**: Implement `LocalScriptRunner`: reject path traversal outside `runs/<run_id>/tree/scripts/`, spawn `python3` with `shell: false` and `detached: true`, lock `cwd` to `runs/<run_id>/delta/workspace/`, restrict env to `PATH`, `LANG`, `LC_ALL`, `TMPDIR`, cap stdout/stderr at `65536` bytes, and kill the process group (`-pid`) on timeout or abort.

#### 17. `src/server/runtime/plugin-worker-host.ts` (Create) and `src/server/runtime/plugin-worker-entry.ts` (Create)
*   **Type / Scope**: Per-Run `worker_threads` Plugin Host (`c8`)
*   **Proposed Changes**: Spawn one short-lived `worker_threads` worker per run with `execArgv: ['--experimental-strip-types']` loading `runs/<run_id>/tree/plugin/*.ts` in lexicographical order. Dispatch `beforeAssemble`, `beforeToolCall`, `afterToolCall`, and `afterModelResponse` with frozen inputs, `2000ms` per-hook timeout, first-veto short-circuiting, stack-trace logging, and worker termination on run exit or error.

#### 18. `src/server/runtime/tools.ts` (Create), `src/server/runtime/subagent-runner.ts` (Create), and `src/server/runtime/turn-engine.ts` (Create)
*   **Type / Scope**: Built-in Tool Schemas, Subagent Runner & Core Loop (`c1..c8`)
*   **Proposed Changes**: Define JSON schemas and validators for `read_memory`, `write_memory`, `load_skill`, `run_script`, and `run_subagent`. Implement `SubagentRunner` enforcing the `c1..c8` inheritance matrix and `maxSubagentDepth`. Implement `TurnEngine` orchestrating materialization, `PluginWorkerHost`, `TurnEnvelope`, `ActiveRunGuard`, schema validation + bounded repair (`maxToolRepairRetries`), global step/timeout caps (`maxTotalStepsPerTurn`, `turnTimeoutMs`), and `TrajectoryLogger` emission.

#### 19. Graduated Seed Ladder Files (Create):
*   `seed/L0-system-prompt/systemprompt.md` (Create)
*   `seed/L1-guardrails-guidance/guardrails.md` (Create)
*   `seed/L1-guardrails-guidance/tool_descriptions/tool_guidance.md` (Create)
*   `seed/L2-memory/LongTermMEMORY.md` (Create)
*   `seed/L3-skills-scripts/skills/release-notes/SKILL.md` (Create)
*   `seed/L3-skills-scripts/scripts/word_stats.py` (Create)
*   `seed/L4-full-harness/sub_agents/fact_checker/AGENT.md` (Create)
*   `seed/L4-full-harness/plugin/block_secret_args.ts` (Create)
*   `seed/starter-prompts.json` (Create)
*   **Type / Scope**: Graduated Educational Seed Snapshots (`L0` through `L4`)
*   **Proposed Changes**: Provide minimal, commented additive seed layers (each level inherits previous levels' files) plus one canonical starter prompt per level in `seed/starter-prompts.json` so learners can step from `L0` to `L4` and observe each newly unlocked capability.

#### 20. `tests/unit/memory-store.test.ts` (Create), `tests/unit/script-runner.test.ts` (Create), `tests/unit/plugin-worker-host.test.ts` (Create), `tests/unit/subagent-runner.test.ts` (Create), and `tests/unit/turn-engine.test.ts` (Create)
*   **Type / Scope**: Phase 3 Unit & Integration Tests
*   **Proposed Changes**: Test `MarkdownMemoryStore` read/append/replace/hash, `LocalScriptRunner` path-traversal rejection + timeout process-group kill + byte caps, `PluginWorkerHost` ESM isolation across snapshot changes + veto short-circuiting + timeout/crash containment, `SubagentRunner` depth cap + inheritance matrix + `parent_step_id`, and `TurnEngine` tool-call repair/iteration/global step caps using `StubModelClient`.

*Phase 3 Checkpoint:* `npm run typecheck && npm run lint && npm run test:unit`

---

### Phase 4: HTTP/SSE Server & API

#### 21. `src/server/http/router.ts` (Create) and `src/server/index.ts` (Create)
*   **Type / Scope**: `node:http` REST & SSE Server
*   **Proposed Changes**: Implement `node:http` router exposing `/healthz`, `/readyz` (bypassing live Ollama probe when `MODEL_CLIENT_MODE=stub`), `GET/POST /api/snapshots`, `GET /api/snapshots/:id`, `GET/POST /api/runs`, `GET /api/runs/:id`, `POST /api/runs/:id/turns`, `POST /api/runs/:id/cancel`, `POST /api/runs/:id/save-memory-snapshot`, and `GET /api/runs/:id/events` (SSE with `id`, `event`, `data`, `15s` heartbeat, `Last-Event-ID`, and `?after_seq=N`). Emit structured JSON logs to stdout and serve built static frontend assets from `dist/web/` in production mode.

#### 22. `tests/unit/http-router.test.ts` (Create)
*   **Type / Scope**: Phase 4 API Integration Tests
*   **Proposed Changes**: Test `/healthz`, `/readyz` (stub mode and unreachable Ollama failure mode), snapshot creation/forking, run creation with clamped overrides, turn execution + SSE streaming + `?after_seq=N` replay, `save-memory-snapshot`, and run cancellation.

*Phase 4 Checkpoint:* `npm run typecheck && npm run lint && npm run test:unit`

---

### Phase 5: Lit/`en-reve` Web Workbench UI & Playwright E2E/Accessibility Tests

#### 23. `src/web/state/run-store.ts` (Create) and `src/web/state/api-client.ts` (Create)
*   **Type / Scope**: Run-Scoped Signal State & HTTP/SSE Client
*   **Proposed Changes**: Implement instantiable `RunStore` (`Signal.State`, `Signal.Computed`, `SignalArray`, `SignalMap`; zero module-level singletons) managing messages, per-step/per-component attribution, offered vs. invoked entries, parent-run delta badges, SSE `seq`-gap catch-up (`?after_seq=N`), inline edit state, and fork-and-replay actions.

#### 24. `src/web/index.html` (Create), `src/web/main.ts` (Create), `src/web/components/harness-workbench.ts` (Create), `src/web/components/harness-snapshot-selector.ts` (Create), `src/web/components/harness-run-switcher.ts` (Create), `src/web/components/harness-run-view.ts` (Create), `src/web/components/harness-chat-pane.ts` (Create), `src/web/components/harness-inspector-pane.ts` (Create), and `src/web/components/harness-component-card.ts` (Create)
*   **Type / Scope**: Client-Rendered Lit + `en-reve` Web Components
*   **Proposed Changes**: Build keyboard-accessible Lit components importing `@en-reve/elements/define/<name>.js` (`en-splitter`, `en-transcript`, `en-button`, `en-badge`, `en-card`, `en-disclosure`, `en-select`, `en-switch`, `en-textarea`, `en-tabs`, verified against installed `public-api.json` and `custom-elements.json`) and loading `@en-reve/tokens/default.css`. Avoid top-level `window`/`document` access. Support graduated `L0..L4` selection, starter prompt chips, live chat + cancel, historical run switching, and per-card inspection, inline editing, ablation toggling, fork-and-replay, and save-memory-as-snapshot.

#### 25. `tests/unit/run-store.test.ts` (Create) and `tests/e2e/workbench.spec.ts` (Create)
*   **Type / Scope**: Phase 5 State Unit Tests & Browser E2E/Accessibility Tests
*   **Proposed Changes**:
    *   `tests/unit/run-store.test.ts`: Test SSE delta application, `seq`-gap catch-up fetch, parent-run delta badge computation, and isolated dual-`RunStore` instances.
    *   `tests/e2e/workbench.spec.ts`: Run real Chromium via Playwright against the built server in `MODEL_CLIENT_MODE=stub` covering CUJ 1 (graduated seed `L4` live turn + 8-component per-step attribution), CUJ 2 (inline component edit + ablation toggle + fork-and-replay + switching between `R2` and `R1`), CUJ 3 (budget truncation, malformed tool call, and run cancellation), plus `@axe-core/playwright` and keyboard navigation / ARIA checks across all panes.

*Phase 5 Checkpoint:* `npm run verify`

### Verification Plan

*   **Static Analysis, Formatting & Typecheck:** `npm run typecheck` (`tsc --noEmit` across server and web tsconfigs) and `npm run lint` (`biome check .`, zero `any`, zero unused imports).
*   **Unit & Integration Tests:** `npm run test:unit` (Vitest across all 10 unit/integration test files covering storage, materializer, trajectory/redactor, envelope, `MemoryStore`, `ScriptRunner`, `PluginWorkerHost`, `SubagentRunner`, `TurnEngine`, `http-router`, and `RunStore`).
*   **Compilation/Build:** `npm run build` (compiles server TypeScript to `dist/server/` and builds Vite frontend bundle to `dist/web/`).
*   **Browser E2E & Accessibility Tests:** `npm run test:e2e` (Playwright in Chromium with `MODEL_CLIENT_MODE=stub` verifying CUJs 1–3, keyboard navigation, and `@axe-core/playwright` checks).
*   **Single Full-Suite Command:** `npm run verify` (and `npm test`) runs typecheck, lint, unit tests, build, and Playwright E2E tests in sequence.
*   **Manual Local Ollama Smoke Test:** Start local Ollama with the configured `OLLAMA_MODEL` tag, run `npm run dev`, verify `GET /readyz` returns `200`, step through the `L0` -> `L4` starter prompts in `seed/starter-prompts.json` to verify built-in tool calls (`read_memory`/`write_memory`, `load_skill`, `run_script`, `run_subagent`) and `plugin` hooks (`block_secret_args.ts`), and inspect `DATA_DIR/runs/<run_id>/tree/` and `trajectory.jsonl`.

--------------------------------------------------------------------------------

*Drafted with EGM*
