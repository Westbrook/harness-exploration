import fs from "node:fs";
import path from "node:path";
import type { SnapshotEdit, StarterPromptEntry } from "../../shared/types.js";
import type { SnapshotStore } from "./snapshot-store.js";

function readSeedFile(seedRoot: string, relPath: string): string {
  return fs.readFileSync(path.join(seedRoot, relPath), "utf8");
}

export function loadStarterPrompts(seedRoot: string): StarterPromptEntry[] {
  const filePath = path.join(seedRoot, "starter-prompts.json");
  if (!fs.existsSync(filePath)) {
    return [];
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as StarterPromptEntry[];
}

/**
 * Seeds the graduated L0 -> L4 baseline ladder when the snapshots table is empty.
 */
export function seedGraduatedLadderIfEmpty(store: SnapshotStore, seedRoot: string): void {
  if (store.listSnapshots().length > 0) {
    return;
  }

  const l0Edits: SnapshotEdit[] = [
    {
      component: "system_prompt",
      relPath: "systemprompt.md",
      content: readSeedFile(seedRoot, "L0-system-prompt/systemprompt.md"),
    },
  ];
  const l0 = store.createSnapshot(
    {
      parentSnapshotId: null,
      name: "L0: System Prompt Only",
      description: "Baseline role framing (c1) with no guardrails, memory, tools, or middleware.",
      edits: l0Edits,
    },
    { isSeed: true },
  );

  const l1 = store.createSnapshot(
    {
      parentSnapshotId: l0.snapshotId,
      name: "L1: + Guardrails & Tool Guidance",
      description: "Adds soft behavioral constraints (c2) and tool-use instructions (c4).",
      edits: [
        {
          component: "guardrails",
          relPath: "guardrails.md",
          content: readSeedFile(seedRoot, "L1-guardrails-guidance/guardrails.md"),
        },
        {
          component: "tool_guidance",
          relPath: "tool_descriptions/tool_guidance.md",
          content: readSeedFile(
            seedRoot,
            "L1-guardrails-guidance/tool_descriptions/tool_guidance.md",
          ),
        },
      ],
    },
    { isSeed: true },
  );

  const l2 = store.createSnapshot(
    {
      parentSnapshotId: l1.snapshotId,
      name: "L2: + Memory",
      description:
        "Adds persistent LongTermMEMORY.md (c3) with read_memory and write_memory tools.",
      edits: [
        {
          component: "memory",
          relPath: "LongTermMEMORY.md",
          content: readSeedFile(seedRoot, "L2-memory/LongTermMEMORY.md"),
        },
      ],
    },
    { isSeed: true },
  );

  const l3 = store.createSnapshot(
    {
      parentSnapshotId: l2.snapshotId,
      name: "L3: + Skills & Scripts",
      description:
        "Adds progressive-disclosure workflow skills (c6) and executable Python helpers (c7).",
      edits: [
        {
          component: "skills",
          relPath: "skills/release-notes/SKILL.md",
          content: readSeedFile(seedRoot, "L3-skills-scripts/skills/release-notes/SKILL.md"),
        },
        {
          component: "scripts",
          relPath: "scripts/word_stats.py",
          content: readSeedFile(seedRoot, "L3-skills-scripts/scripts/word_stats.py"),
        },
      ],
    },
    { isSeed: true },
  );

  store.createSnapshot(
    {
      parentSnapshotId: l3.snapshotId,
      name: "L4: Full 8-Component Harness",
      description:
        "Adds isolated child subagents (c5) and deterministic worker_threads middleware plugins (c8).",
      edits: [
        {
          component: "subagents",
          relPath: "sub_agents/fact_checker/AGENT.md",
          content: readSeedFile(seedRoot, "L4-full-harness/sub_agents/fact_checker/AGENT.md"),
        },
        {
          component: "plugins",
          relPath: "plugin/block_secret_args.ts",
          content: readSeedFile(seedRoot, "L4-full-harness/plugin/block_secret_args.ts"),
        },
      ],
    },
    { isSeed: true },
  );
}
