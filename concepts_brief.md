# Local-First 8-Component Agent Harness & Workbench

* **Author:** Westbrook Johnson
* **Date:** 2026-12-07

## Overview

This project builds a local-first agent harness and client-rendered web workbench for exploring, inspecting, and iterating on agent configurations modeled on the 8 components of `google-research/harness2`: `system prompt`, `guardrails`, `memory`, `tool guidance`, `skills`, `subagents`, `scripts`, and `plugins`.

The target user is a developer running local models through Ollama (using `/api/chat` native tool calling with local models such as Qwen 4 or Inkling 2 Mini) who wants to see how each harness component affects each model turn, adjust individual components, and preserve reproducible history. Component snapshots are stored in SQLite, projected to a `harness2`-compatible `c1..c8` directory tree on disk for execution, and recorded as append-only JSONL trajectory logs. The browser interface is built from reusable Lit/`en-reve` components and `signal-polyfill` state, starting as a live chat paired with an 8-component turn inspector and structured so those same components can later be arranged side by side to compare tweaked runs. Local development comes first, with a single containerized Node service as the packaging target.

## Analysis

### Reviewer Status

| Reviewer | Lens | Status |
| --- | --- | --- |
| `design_critic` | Cost, Quota, Token Economics & Architectural Bottlenecks | completed |
| `codebase_details` | Observability & Operational Debuggability | completed |
| `zoom_out` | Contrarian / YAGNI & Code Minimization | completed |
| `comprehension` | UX & Developer Ergonomics | completed |
| `implementation_readiness` | Migration & Backward Compatibility | completed |
| `structural` | Long-Term Tech Debt & Maintainability | completed |
| `inventive_catalyst` | Contradiction Elimination & Inventive Transforms | completed |

### Key Risks, Contradictions & Catalog Patterns

#### 1. Dual Source of Truth: SQLite Snapshots vs. Materialised `c1..c8` Tree vs. JSONL Logs (Blocker)
* **Risk & Contradiction:** Maintaining SQLite snapshots, a materialised `c1..c8` file tree on disk, and separate append-only JSONL trajectory files creates three state stores with overlapping authority. Concurrent runs, subagents, interrupted materialisation, runtime writes (`memory.md` and script outputs), or manual edits to disk files cause silent drift between what SQLite recorded and what the harness executed. From a YAGNI perspective, materialising `c1..c8` to disk before the Python `harness2` substrate is attached also adds sync complexity before the core workflow is proven.
* **Catalog Pattern:** **Cheap Dispensables** and **Segmentation**.
* **Resolution Direction:** Treat SQLite (with content-addressed component blobs) as the single source of truth for immutable component snapshots. Materialise each run atomically (stage then rename) into an isolated, disposable, read-only `c1..c8` directory keyed by `run_id` using hardlinks or copy-on-write clones from a content-addressed cache. Segment mutable runtime state (`memory.md` writes and script workspace outputs) into a per-run writable subdirectory or delta layer, record pre-turn/post-turn SHA-256 hashes in the trajectory log, and commit runtime mutations back to SQLite as a child snapshot at turn or run boundaries. Store all persisted paths relative to a configurable `DATA_DIR` and add a workspace garbage-collection policy.

#### 2. Small Local Model Context Limits, Tool-Call Instability & Ollama Concurrency (Blocker)
* **Risk & Contradiction:** Exposing all 8 components simultaneously conflicts with the small context windows (Ollama defaults `num_ctx` to 2048 or 4096 unless set explicitly), VRAM limits, and native tool-calling reliability of local models. Loading full component payloads plus tool schemas and an unbounded `memory.md` can cause Ollama to silently drop leading tokens (including `system prompt` or `guardrails`) or spill KV cache to system RAM. Concurrent `subagents` or future side-by-side runs also serialize behind Ollama's low default parallelism (`OLLAMA_NUM_PARALLEL`) and can cause VRAM weight thrashing if different models are requested.
* **Catalog Pattern:** **Dynamics**, **Beforehand Cushioning**, and **Blessing in Disguise**.
* **Resolution Direction:** Pass and validate `num_ctx` explicitly on every Ollama call, allocate deterministic per-component token budgets, and enforce hard caps on tool-call iterations, subagent recursion depth, and injected `memory.md` size. Use progressive disclosure (**Dynamics**) so `skills`, `subagents`, and `scripts` send compact indexes by default and load full definitions on demand. Place a schema validator and bounded repair/retry loop between model tool-call output and execution (**Beforehand Cushioning**). Record Ollama timing and token metrics (`load_duration`, `prompt_eval_count`, `eval_count`, `done_reason`), per-component token share, truncation events, and malformed tool calls in the trajectory log and inspector (**Blessing in Disguise**). Add a bounded inference queue with `AbortController` cancellation and startup/turn pre-flight checks (Ollama reachability, exact model tag presence, tool-call support).

#### 3. Per-Component Turn Attribution vs. Flat Payload Assembly & Provider Coupling (Blocker)
* **Risk & Contradiction:** Concatenating components into a plain prompt string or allowing in-process middleware to mutate raw Ollama `/api/chat` payloads makes accurate per-component attribution in the 8-component inspector impossible without fragile post-hoc diffing. Coupling trajectories and UI directly to Ollama's wire format also breaks replay and comparison when Ollama or model payloads change or when `harness2` is attached later.
* **Catalog Pattern:** **Intermediary** and **Inversion**.
* **Resolution Direction:** Introduce an immutable turn-assembly envelope consisting of ordered segments tagged with component name, snapshot ID, and operation (`append`, `replace`, `filter`, `tool-register`). Invert telemetry so components and plugins return typed transforms against this envelope rather than mutating raw request JSON; the runtime logs every transform and projects the final envelope into Ollama's `/api/chat` request behind a narrow, provider-agnostic `ModelClient` adapter (reusing the official `ollama` JS SDK rather than custom HTTP/stream plumbing). Require a versioned JSONL envelope (`schema_version`, event type discriminator, additive-only evolution) and an end-to-end correlation hierarchy (`session_id`, `run_id`, `turn_id`, `step_id`, `parent_step_id`, `snapshot_id`) across HTTP/SSE streams, server logs, subagents, plugins, and scripts.

#### 4. Versioned `c8` Plugins vs. Node ESM Caching, Fault Isolation & `harness2` Compatibility (Major)
* **Risk & Contradiction:** Running `plugins` as typed in-process Node middleware conflicts with snapshot versioning and side-by-side tweaking: Node's ESM loader (`"type": "module"` in `package.json`) caches imported modules for the process lifetime, so updated plugin snapshots either run stale code or leak module-graph memory. Uncaught exceptions, synchronous blocks, or shared module state in a plugin can crash the server or leak state between runs. In-process Node middleware also lacks an obvious on-disk representation for `harness2` compatibility.
* **Catalog Pattern:** **Extraction / Taking Out** and **Cheap Dispensables**.
* **Resolution Direction:** Define a narrow, versioned plugin hook contract receiving frozen/cloned inputs and returning structured transforms or vetoes, instantiated per run. Execute per-run plugins (or the per-run harness loop) inside a short-lived `worker_threads` worker (terminated when the run finishes or the snapshot changes) with explicit timeouts and error boundaries, capturing hook duration, payload diff summaries, and stack traces in the trajectory log. Require a declarative on-disk manifest/source layout for `c8` inside the materialised tree.

#### 5. Undefined `c1..c8` Contract, Component Scope & Boundary Ergonomics (Major)
* **Risk:** The concept does not yet map the 8 component names to `c1..c8` directories, specify their file formats, or separate overlapping responsibilities (`tool guidance`, `skills`, `scripts`, `plugins`). Building all 8 execution subsystems up front before validating the core prompt-assembly and inspection loop risks rework once real local-model behavior is observed. Similarly, designing `ScriptRunner` and `MemoryStore` around host paths or synchronous local file I/O will break later transitions to a Docker sandbox (which also risks a Docker-in-Docker trap inside a Node container) or an indexed FTS5/embedding store.
* **Resolution Direction:** Key internal storage, runtime code, and UI components by stable component names (`system_prompt`, `guardrails`, `memory`, `tool_guidance`, `skills`, `subagents`, `scripts`, `plugins`) and isolate `c1..c8` directory mapping inside a dedicated `Harness2Materialiser` adapter pinned to a specific `harness2` layout version. Define `ScriptRunner` and `MemoryStore` as strictly asynchronous, value-oriented, transport-agnostic interfaces: `ScriptRunner` takes relative workspace inputs, allowlisted env vars, hard timeouts, stdout/stderr byte caps, and process-group termination (recording `runner_type` and `runner_version`); `MemoryStore` binds reads/writes to `(runId, turnId)` and uses delimited plain-text entries in `memory.md` with idempotent `rebuildIndex()` / export hooks. Consider staging v1 execution so prompt-assembly components run end to end first while execution-heavy slots (`guardrails`, `subagents`, `scripts`, `plugins`) can be phased in behind fixed interfaces.

#### 6. Operational Reliability, UI State Scoping & Workspace Rule Alignment (Major)
* **Risk:** Without explicit operational contracts, SQLite write contention (`SQLITE_BUSY`), unmanaged schema migrations, truncated JSONL lines after a crash, leaked environment secrets in tool outputs, and unbounded browser memory from streaming full component payloads will degrade debugging and reliability. Additionally, `AGENTS.md` mandates SSR and Netlify-first architecture, and both `AGENTS.md` and `skills-lock.json` reference sibling local `../en-reve` paths that will fail inside a container build.
* **Resolution Direction:** Enable SQLite WAL mode with a serialized write path, versioned `schema_migrations` (with automatic pre-migration backup and fail-closed newer-schema detection), and JSONL byte-offset indexing in SQLite for fast turn inspection with tolerant truncated-tail parsing. Add structured JSON stdout logging, `/healthz` and `/readyz` endpoints, and a secret-redaction filter ahead of JSONL persistence and UI streaming. Scope Lit/`en-reve` + `signal-polyfill` UI components to injected run/turn stores (no module-level singletons), stream compact deltas with monotonic sequence numbers for desync recovery, and lazy-load full per-component payloads. Document the v1 SSR and Netlify exclusions explicitly as project-level exceptions to `AGENTS.md`, keep Lit components free of top-level `window`/`document` access so SSR remains addable, and specify vendored `.tgz` packaging (or build-context bundling) for `@en-reve/*` before writing Dockerfiles.

### Secondary Trade-offs

* **Atomic per-run `c1..c8` workspaces** add content-hash bookkeeping, workspace garbage collection, and filesystem differences across local hosts and Docker bind mounts.
* **Intermediary turn-assembly envelopes and structured attribution** prevent plugins from directly mutating raw Ollama JSON payloads and increase JSONL log size per turn.
* **`worker_threads` plugin isolation** requires structured-cloneable inputs/outputs across the worker boundary and adds tens of milliseconds of worker cold-start latency per run.
* **Progressive disclosure and bounded tool-call repair** add extra model round-trips when loading deferred skills/schemas or repairing invalid tool calls, and token counts remain approximate unless matched to each model's exact tokenizer.
* **SQLite WAL + JSONL byte-offset indexing** introduces a small index-maintenance step per written trajectory record in exchange for avoiding full-file scans in the inspector and future comparison view.

### Ideal Final Result (IFR)

Every run executes against an isolated, reproducible `c1..c8` workspace derived from an immutable SQLite snapshot; the same typed assembly pipeline that builds each Ollama `/api/chat` request produces exact per-component attribution, token budgets, and fault diagnostics in versioned JSONL trajectories; runtime mutations and tweaked snapshots remain isolated without leaking state or crashing the workbench server; and the Lit/`en-reve` chat and 8-component inspector render directly from that event stream while remaining ready to rearrange into side-by-side run comparisons.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * Local-first Node TypeScript agent harness backed by local Ollama (`/api/chat` native tool calling) behind a narrow `ModelClient` boundary.
  * Snapshot versioning in SQLite for all 8 `harness2`-aligned components (`system prompt`, `guardrails`, `memory`, `tool guidance`, `skills`, `subagents`, `scripts`, `plugins`) with atomic, isolated projection to a `harness2`-compatible `c1..c8` directory tree.
  * Versioned, append-only JSONL trajectory logs with end-to-end correlation IDs, per-component attribution, Ollama telemetry, and secret redaction.
  * Swappable async boundaries for `ScriptRunner` (constrained local runner in v1, transport-agnostic for future Docker sandbox) and `MemoryStore` (delimited `memory.md` in v1, indexable later without breaking `memory.md` export).
  * Typed in-process `plugins` middleware with per-run isolation, timeout/error boundaries, and an on-disk `c8` representation.
  * Client-rendered Lit/`en-reve` + `signal-polyfill` web workbench pairing live chat with an 8-component turn inspector, built from run-scoped reusable components that can later be composed side by side.
  * Container-ready configuration (`OLLAMA_BASE_URL`, `DATA_DIR`, `PORT`, relative persisted paths, `/healthz` and `/readyz`) while optimizing for local development first.

* **Out-of-Scope Non-Goals (v1):**
  * Lit SSR and Declarative Shadow DOM hydration (deferred for v1; components still avoid top-level browser globals).
  * Netlify serverless hosting or Functions backend.
  * Full `google-research/harness2` Python substrate attachment and execution.
  * Docker-based script sandboxing (interface prepared; implementation deferred past v1).
  * Indexed, FTS5, or vector/embedding memory storage (interface prepared; implementation deferred past v1).
  * Side-by-side comparison editor UI and multi-run diffing workflows (component seams prepared; UI deferred past v1).
  * Multi-provider remote LLM support or custom fallback structured-output parsers for models that lack native tool calling.

## Alternatives Weighed

* **Netlify serverless backend:** Rejected by author. Stateless functions, execution timeouts, and lack of persistent local filesystem/SQLite/Ollama access conflict with a long-running local-first harness that materialises `c1..c8` trees, runs local scripts, and streams multi-step turns. A single containerized Node service direction is used instead.
* **Fallback structured-output parser for non-tool-calling models:** Rejected by author. Adds extra prompt/parser piping and failure modes when Ollama's native `/api/chat` tool calling is already supported by target local models (such as Qwen 4 and Inkling 2 Mini).
* **Plain files on disk only (no SQLite versioning):** Rejected by author. Versionability and reproducible snapshots of the 8 components are core v1 requirements; plain files alone do not provide atomic snapshot manifests, queryable run metadata, or fast random-access turn indexing.
* **Containerizing `plugins` (`c8`) in v1:** Rejected by author. Running plugins in separate containers adds IPC, serialization, and lifecycle overhead for fast per-turn middleware hooks; typed in-process (or `worker_threads`-isolated) Node middleware keeps local iteration and debugging direct.
* **Indexed / FTS5 / embedding memory store in v1:** Deferred by author. A plain `memory.md` file behind a swappable async `MemoryStore` interface keeps v1 simple and human-inspectable while leaving an upgrade path to FTS5 or embeddings later.
* **Lit SSR + Declarative Shadow DOM in v1:** Deferred by author. Client-rendered Lit/`en-reve` reduces v1 server complexity for a local developer workbench while retaining module hygiene (no top-level browser globals) so SSR can be added later.

## Key Decisions & Staging for Next Steps

### Adopted Architectural Decisions (from Goldfish Review)

1. **Single Source of Truth & Atomic Materialisation:** SQLite (WAL mode, serialized writes, versioned `schema_migrations`) is the authoritative store for immutable component snapshots and run metadata. Each run atomically materialises a disposable, read-only `c1..c8` workspace on disk keyed by `run_id`; mutable runtime outputs (`memory.md` edits and script workspace files) live in a per-run writable delta layer and are committed back to SQLite at turn/run boundaries with pre/post SHA-256 hashes recorded in the trajectory log.
2. **Local Model Budgeting & Bounded Execution:** Pass and validate `num_ctx` explicitly on every Ollama `/api/chat` request behind a narrow `ModelClient` adapter (using the official `ollama` JS SDK). Enforce deterministic per-component token budgets, progressive disclosure for `skills`/`subagents`/`scripts` (compact indexes in prompt, full bodies loaded on demand), a schema validator with bounded tool-call repair/iteration caps, and a bounded Ollama inference queue with `AbortController` cancellation and startup/turn pre-flight checks.
3. **Typed Turn-Assembly Envelope & Correlation Hierarchy:** Assemble each turn as an immutable ordered segment envelope tagged with component name, snapshot ID, and operation (`append`, `replace`, `filter`, `tool-register`) before projecting to Ollama's wire format. Persist versioned JSONL trajectories (`schema_version`, additive-only events, secret-redaction filter, SQLite byte-offset indexing) with end-to-end correlation IDs (`session_id`, `run_id`, `turn_id`, `step_id`, `parent_step_id`, `snapshot_id`).
4. **Per-Run Plugin Isolation (`c8`):** Execute typed `plugins` middleware inside short-lived per-run `worker_threads` workers with frozen/cloned inputs, explicit timeouts, and error boundaries, eliminating Node ESM cache staleness and server crash risk while keeping an explicit declarative on-disk `c8` layout inside the materialised tree.
5. **Transport-Agnostic Runtime Boundaries & Stable Internal Keys:** Key internal storage, runtime code, and UI by stable component names (`system_prompt`, `guardrails`, `memory`, `tool_guidance`, `skills`, `subagents`, `scripts`, `plugins`) and isolate `c1..c8` directory mapping in a dedicated `Harness2Materialiser` adapter. Keep `ScriptRunner` and `MemoryStore` strictly async and value-oriented so Docker script sandboxing and indexed/FTS5/embedding memory can be swapped in without rewriting the loop or inspector.
6. **Run-Scoped UI State & Container Readiness:** Scope Lit/`en-reve` + `signal-polyfill` UI components to injected run/turn stores (no module-level singletons, no top-level `window`/`document` access), stream compact deltas with monotonic sequence numbers, lazy-load full component payloads, store all persisted paths relative to `DATA_DIR`, and expose `/healthz` and `/readyz`.

### Concrete Parameters to Specify in `/egm-draft`

1. **Exact `c1..c8` Mapping Table:** Pin the `google-research/harness2` commit/layout version and exact file/directory contract for each of the 8 components (including `c8` on-disk layout).
2. **Phased Implementation Order:** Define the build order across the 8 components so the core prompt-assembly, trajectory, and 8-slot inspector loop runs end to end early, followed by `guardrails`, `subagents`, `scripts`, and `plugins` behind the locked interfaces.
3. **Concrete Defaults & Repo Packaging:** Lock default `num_ctx`, per-component token budgets, max tool-call iterations, exact Ollama model tags, documented v1 exceptions to `AGENTS.md` (no SSR, no Netlify), and container-safe `@en-reve/*` packaging (vendored `.tgz` tarballs vs. build-context copy).
