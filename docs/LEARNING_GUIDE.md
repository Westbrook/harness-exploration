# 8-Component Agent Harness — Hands-On Learning Guide

Use this five-step progression inside the workbench (also accessible directly via the **Learning Guide** drawer in the top bar) to understand what each component (`c1..c8`) unlocks and how they work together.

---

## Lab 1: Climb the `L0` → `L4` Seed Ladder

Switch snapshots in the **Snapshot** selector and run each level's starter prompt chip while watching the 8-component inspector:

1. **`L0` (`c1: system_prompt`):** Run the `L0` starter prompt. Zero tools are registered and `c2..c8` remain `idle`. Compare `est prompt` (`Math.ceil(chars / 4)`) against `actual prompt` (`prompt_eval_count`) to observe local-model tokenization.
2. **`L1` (`+ c2: guardrails`, `c4: tool_guidance`):** Run the `L1` prompt. Both are always-on text segments injected into the system message on every turn, consuming context tokens before any tool runs.
3. **`L2` (`+ c3: memory`):** Run the `L2` prompt (`Remember that...`), then ask a follow-up question in the same run. Watch `write_memory` update `data/runs/<run_id>/delta/LongTermMEMORY.md` without polluting the snapshot list. Click **Save memory as snapshot** on `c3` to promote runtime memory into an immutable snapshot.
4. **`L3` (`+ c6: skills`, `c7: scripts`):** Run the `L3` prompt (`Draft release notes...`). Inspect **Offered vs. Invoked** on `c6` and `c7`: only compact metadata indexes enter the prompt on Step 1 (progressive disclosure), and `release-notes/SKILL.md` + `word_stats.py` load/execute only when invoked.
5. **`L4` (`+ c5: subagents`, `c8: plugins`):** Run the `L4` prompt. Inspect `fact_checker` running in a fresh child context linked by `parent_step_id`, and `block_secret_args.ts` running inside an isolated per-run `worker_threads` worker.

---

## Lab 2: Ablation & Editing Experiments (Cause and Effect)

Isolate individual components by toggling or editing one variable at a time:

1. **Soft prompt guardrails (`c2`) vs. deterministic plugins (`c8`):**
   - On `L4`, run the `L4-veto` starter prompt (asking for an exact word count on a header containing `Bearer demo-token-12345678`). Watch `c8` (`block_secret_args.ts`) deterministically veto the tool call in **Plugins → Inspect trace** (if your local model obeys `c2` guardrails and refuses before calling the tool, toggle **c2 Guardrails** OFF and replay).
   - Toggle **Enable Plugins** OFF on `c8` (forks a snapshot and replays the prompt), then compare the two runs in **Run History**. This demonstrates why `c8` is the only layer the model cannot skip.
2. **Test `c4` (`tool_guidance`) on a local model:**
   - Toggle **Enable Tool Guidance** OFF on `L3` or `L4` and replay a multi-tool prompt. Watch whether tool selection or argument formatting degrades (`tool_call_invalid` events are dual-tagged on `tool_guidance` and the target tool's component).
3. **Inline edit + Fork & Replay:**
   - Click **Edit & fork** on `c6` (`release-notes/SKILL.md`) or `c7` (`word_stats.py`), adjust the instructions or script output, click **Fork snapshot & replay prompt**, and compare the delta badges (`+N tok, +N evt`) against the parent run.
4. **Clear & Retry:**
   - Use **Clear & Retry** in the chat toolbar at any time to start a fresh run on the same snapshot, or **Force cancel active run** if a local Ollama generation stalls.

---

## Lab 3: Inspect On-Disk Artifacts & Runtime Code

Open `data/runs/<run_id>/` alongside the server code to connect the UI to the underlying contracts:

- `data/runs/<run_id>/tree/` vs. `delta/` ↔ `src/server/materialiser/harness2-materialiser.ts` (`OPENCODE_SURFACE` read-only tree vs. mutable runtime `LongTermMEMORY.md` and script workspace).
- `data/runs/<run_id>/trajectory.jsonl` ↔ `src/server/runtime/envelope.ts` and `src/server/runtime/turn-engine.ts` (redacted event stream driving every card).
- `src/server/runtime/plugin-worker-host.ts` (per-run `worker_threads` isolation preventing ESM cache staleness when editing `plugin/*.ts`).

---

## Lab 4: Manual `harness2` Propose–Probe–Compose Cycle

Practice one manual refinement and hardening cycle before automating with `google-research/harness2`:

1. **Propose & Probe — Recall vs. Placement (`c2` vs. `c4`):**
   - Start from an `L4` multi-step prompt where your local Ollama model stops early (for example, skipping `fact_checker` after `load_skill` + `run_script`).
   - Fork two competing candidate snapshots from `L4`:
     - **Candidate A (`c2: guardrails.md`):** Add a pinned completion rule such as `- All appropriate tool calls for a request must be made before finalizing your response.`
     - **Candidate B (`c4: tool_descriptions/tool_guidance.md`):** Tighten tool sequencing instead (e.g., complete every requested workflow step—including `run_subagent` verification—before finalizing, while skipping unneeded tools).
   - Replay the same multi-step prompt on both candidates and check whether `c5` (`fact_checker`) reliably moves from **Offered** to **Invoked**.
2. **Probe Restraint & Component Boundary Leakage:**
   - On each candidate snapshot, send a simple conversational prompt that needs **zero** tools (e.g., `"Explain in two sentences what an agent harness does."`) to test whether the rule causes **over-calling / tool spam**, extra steps, or wasted tokens.
   - Toggle **Enable Tool Guidance** (`c4`) OFF on Candidate A vs. Candidate B to observe how placing general tool policy in `c2` leaks across `c4` ablations.
3. **Compose & Choose Enforcement Level (`c2`/`c4` vs. `c8`):**
   - Switch between runs in **Run History** and compare **Offered vs. Invoked**, step counts, and `actual prompt` / `eval` tokens.
   - Keep the wording and component placement that maximizes multi-step recall without hurting restraint—or, if prompt-level compliance in `c2`/`c4` remains inconsistent for a hard invariant, promote the check to a deterministic `c8` plugin (`beforeToolCall` / `afterModelResponse`).

---

## Lab 5: Regression Suite & `harness2` Hardening Prep

Bridge from one manual cycle to repeatable evaluation before automating with `google-research/harness2`:

1. **Build a mini regression suite (4–6 prompts):**
   - Pair **recall** prompts (multi-step `skill` + `script` + `subagent`), **restraint** prompts (zero-tool chat), and **safety** prompts (dummy `Bearer` / `sk-` values) so every candidate snapshot is scored against regressions, not just one target task.
2. **Promote a probabilistic rule into a deterministic `c8` plugin:**
   - Edit `c8` to add a second plugin (e.g., an `afterModelResponse` hook in `plugin/`) that enforces a hard invariant—such as rejecting finalization if a required step wasn't logged in the turn—and verify it fires inside `worker_threads` even when `c2`/`c4` are relaxed.
3. **Stress-test token budgeting & truncation:**
   - Lower `num_ctx` (or bloat `LongTermMEMORY.md` / a `SKILL.md`) to trigger `budget_truncated` and `budget_overflow`. Confirm pinned components (`c1`/`c2`) stay protected while lower-priority context trims first.
4. **Score trajectories offline:**
   - Parse `data/runs/<run_id>/trajectory.jsonl` across a batch of runs to summarize pass rate, offered-vs-invoked ratio, step count, and token spend—the exact fitness function an automated `harness2` adapter needs.
