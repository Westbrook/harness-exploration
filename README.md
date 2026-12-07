# Harness Exploration — Local-First 8-Component Agent Harness & Workbench

A local-first Node.js TypeScript agent harness and client-rendered Lit/`@en-reve/*` web workbench for exploring, inspecting, and iterating on the eight runtime components defined by [google-research/harness2](https://github.com/google-research/harness2/tree/6868817518876de8fd170c6a8354daca273b6191) (`OPENCODE_SURFACE`):

| Slot | Component | `OPENCODE_SURFACE` Path | Role |
| --- | --- | --- | --- |
| `c1` | `system_prompt` | `systemprompt.md` | Always-on base role and task framing |
| `c2` | `guardrails` | `guardrails.md` | Always-on prompt-level constraints and skill triggers |
| `c3` | `memory` | `LongTermMEMORY.md` | Persistent facts managed through `MemoryStore` |
| `c4` | `tool_guidance` | `tool_descriptions/tool_guidance.md` | Guidance for native tool selection and arguments |
| `c5` | `subagents` | `sub_agents/<name>/AGENT.md` | Delegated roles executed in fresh child contexts |
| `c6` | `skills` | `skills/<name>/SKILL.md` | Reusable on-demand workflows (progressive disclosure) |
| `c7` | `scripts` | `scripts/<name>.py` | Executable Python helpers via `ScriptRunner` |
| `c8` | `plugins` | `plugin/<name>.ts` | Deterministic middleware hooks in per-run `worker_threads` |

## Prerequisites

- Node.js 22+
- Python 3.12+ (for `LocalScriptRunner`)
- Local [Ollama](https://ollama.com/) with a native tool-calling model installed (e.g., `qwen3:8b`, Qwen 4, or Inkling 2 Mini)
- Vendored `@en-reve/*` tarballs in `vendor/en-reve/` (`tokens`, `styles`, `primitives`, `elements`)

## Setup & Running Locally

```bash
cp .env.example .env
# Edit .env with your installed OLLAMA_MODEL tag
npm install
npm run dev
```

Open `http://localhost:5173`. On first boot, SQLite seeds five graduated snapshots (`L0` through `L4`) plus starter prompts in `seed/starter-prompts.json` so you can step through each added component and observe what capability it unlocks.

### Stub Mode (No Live Ollama Required)

```bash
MODEL_CLIENT_MODE=stub npm run dev
```

## Verification

Run the full verification suite (typecheck, Biome lint, Vitest unit/integration tests, production build, and Playwright browser/accessibility E2E tests):

```bash
npm run verify
```

## v1 Exceptions to `AGENTS.md`

- **Client-rendered UI only (no Lit SSR):** Excluded in v1 to reduce local workbench complexity; all Lit components avoid top-level `window`/`document` access so Lit SSR can be added later.
- **Local Node service (no Netlify backend):** Excluded because the harness requires local SQLite WAL storage, local Ollama streaming loops, and Python subprocess execution.

## Architecture, Design & Learning Guide

- [docs/LEARNING_GUIDE.md](./docs/LEARNING_GUIDE.md) — 4-step hands-on learning progression (also available inside the workbench's **Learning Guide** drawer).
- [docs/designs/local-8-component-agent-harness.md](./docs/designs/local-8-component-agent-harness.md) — EGM-reviewed architecture and implementation plan.
