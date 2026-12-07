import crypto from "node:crypto";
import path from "node:path";
import type {
  ComponentKey,
  EnvelopeSegment,
  EnvelopeSegmentPatch,
  OfferedCatalog,
  SnapshotWithFiles,
  TurnEnvelope,
} from "../../shared/types.js";
import type { ChatMessage } from "../model/model-client.js";
import { parseFrontmatter } from "./frontmatter.js";

export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class BudgetOverflowError extends Error {
  readonly pinnedTokens: number;
  readonly availableTokens: number;

  constructor(pinnedTokens: number, availableTokens: number) {
    super(
      `Pinned components (system_prompt + guardrails = ${pinnedTokens} approx tokens) exceed available prompt budget (${availableTokens} tokens).`,
    );
    this.name = "BudgetOverflowError";
    this.pinnedTokens = pinnedTokens;
    this.availableTokens = availableTokens;
  }
}

export interface AssembleEnvelopeInput {
  runId: string;
  turnId: string;
  stepId: string;
  snapshot: SnapshotWithFiles;
  numCtx: number;
  liveMemoryMarkdown: string;
  overrideSystemPrompt?: string;
  excludeSubagents?: boolean;
}

function truncateToTokenBudget(
  text: string,
  maxTokens: number,
): { content: string; truncated: boolean } {
  const maxChars = Math.max(0, maxTokens * 4);
  if (text.length <= maxChars) {
    return { content: text, truncated: false };
  }
  const suffix = "\n...[truncated by token budget]";
  const sliceLen = Math.max(0, maxChars - suffix.length);
  return { content: `${text.slice(0, sliceLen)}${suffix}`, truncated: true };
}

export function assembleTurnEnvelope(input: AssembleEnvelopeInput): TurnEnvelope {
  const { runId, turnId, stepId, snapshot, numCtx, liveMemoryMarkdown } = input;
  const disabled = new Set<ComponentKey>(snapshot.disabledComponents);

  // Reserve 20% output + 15% tokenizer drift + 10% tool schemas = 45% reserved; 55% for prompt
  const availablePromptTokens = Math.floor(numCtx * 0.55);
  const toolGuidanceBudget = Math.floor(numCtx * 0.08);
  const memoryBudget = Math.floor(numCtx * 0.1);
  const indexBudget = Math.floor(numCtx * 0.07);

  const segments: EnvelopeSegment[] = [];
  const truncatedComponents: ComponentKey[] = [];

  const pushSegment = (
    component: ComponentKey,
    relPath: string,
    content: string,
    operation: EnvelopeSegment["operation"] = "append",
    truncated = false,
  ): void => {
    if (content.trim() === "") {
      return;
    }
    segments.push({
      segmentId: `seg_${crypto.randomUUID().slice(0, 8)}`,
      stepId,
      component,
      snapshotId: snapshot.snapshotId,
      relPath,
      operation,
      content,
      approxTokens: approxTokens(content),
      truncated,
    });
  };

  // c1: system_prompt (pinned)
  if (input.overrideSystemPrompt !== undefined) {
    pushSegment("system_prompt", "AGENT.md", input.overrideSystemPrompt);
  } else if (!disabled.has("system_prompt")) {
    for (const f of snapshot.files.system_prompt) {
      pushSegment("system_prompt", f.relPath, f.content);
    }
  }

  // c2: guardrails (pinned)
  if (!disabled.has("guardrails")) {
    for (const f of snapshot.files.guardrails) {
      pushSegment("guardrails", f.relPath, f.content);
    }
  }

  const pinnedTokens = segments.reduce((sum, s) => sum + s.approxTokens, 0);
  if (pinnedTokens > availablePromptTokens) {
    throw new BudgetOverflowError(pinnedTokens, availablePromptTokens);
  }

  // c4: tool_guidance
  if (!disabled.has("tool_guidance")) {
    const rawGuidance = snapshot.files.tool_guidance.map((f) => f.content).join("\n\n");
    if (rawGuidance.trim() !== "") {
      const { content, truncated } = truncateToTokenBudget(rawGuidance, toolGuidanceBudget);
      if (truncated) {
        truncatedComponents.push("tool_guidance");
      }
      pushSegment(
        "tool_guidance",
        "tool_descriptions/tool_guidance.md",
        content,
        "append",
        truncated,
      );
    }
  }

  // c3: memory (live delta LongTermMEMORY.md)
  if (!disabled.has("memory") && liveMemoryMarkdown.trim() !== "") {
    const { content, truncated } = truncateToTokenBudget(liveMemoryMarkdown, memoryBudget);
    if (truncated) {
      truncatedComponents.push("memory");
    }
    pushSegment("memory", "LongTermMEMORY.md", content, "append", truncated);
  }

  // Progressive disclosure catalogs for c5, c6, c7
  const offered: OfferedCatalog = {
    subagents: [],
    skills: [],
    scripts: [],
  };

  if (!disabled.has("subagents") && !input.excludeSubagents) {
    for (const f of snapshot.files.subagents) {
      if (!f.relPath.endsWith("AGENT.md")) {
        continue;
      }
      const dirName = path.posix.basename(path.posix.dirname(f.relPath));
      const { attributes } = parseFrontmatter(f.content);
      offered.subagents.push({
        name: attributes.name || dirName,
        description: attributes.description || "Delegated subagent role",
      });
    }
    if (offered.subagents.length > 0) {
      const lines = offered.subagents.map((s) => `- ${s.name}: ${s.description}`).join("\n");
      const { content, truncated } = truncateToTokenBudget(
        `Available subagents (invoke with run_subagent):\n${lines}`,
        Math.floor(indexBudget / 3),
      );
      if (truncated) {
        truncatedComponents.push("subagents");
      }
      pushSegment("subagents", "sub_agents/index", content, "tool-register", truncated);
    }
  }

  if (!disabled.has("skills")) {
    for (const f of snapshot.files.skills) {
      if (!f.relPath.endsWith("SKILL.md")) {
        continue;
      }
      const dirName = path.posix.basename(path.posix.dirname(f.relPath));
      const { attributes } = parseFrontmatter(f.content);
      offered.skills.push({
        name: attributes.name || dirName,
        description: attributes.description || "Reusable workflow skill",
      });
    }
    if (offered.skills.length > 0) {
      const lines = offered.skills.map((s) => `- ${s.name}: ${s.description}`).join("\n");
      const { content, truncated } = truncateToTokenBudget(
        `Available skills (load on demand with load_skill):\n${lines}`,
        Math.floor(indexBudget / 3),
      );
      if (truncated) {
        truncatedComponents.push("skills");
      }
      pushSegment("skills", "skills/index", content, "tool-register", truncated);
    }
  }

  if (!disabled.has("scripts")) {
    for (const f of snapshot.files.scripts) {
      if (!f.relPath.endsWith(".py")) {
        continue;
      }
      const name = path.posix.basename(f.relPath);
      const firstComment =
        f.content
          .split("\n")
          .find((l) => l.trim().startsWith("#") || l.trim().startsWith('"""'))
          ?.replace(/^[#"\s]+|["]+$/g, "")
          .trim() || "Executable Python helper";
      offered.scripts.push({ name, description: firstComment });
    }
    if (offered.scripts.length > 0) {
      const lines = offered.scripts.map((s) => `- ${s.name}: ${s.description}`).join("\n");
      const { content, truncated } = truncateToTokenBudget(
        `Available scripts (run with run_script):\n${lines}`,
        Math.floor(indexBudget / 3),
      );
      if (truncated) {
        truncatedComponents.push("scripts");
      }
      pushSegment("scripts", "scripts/index", content, "tool-register", truncated);
    }
  }

  const totalApproxTokens = segments.reduce((sum, s) => sum + s.approxTokens, 0);

  return {
    runId,
    turnId,
    stepId,
    snapshotId: snapshot.snapshotId,
    segments,
    offered,
    totalApproxTokens,
    budgetLimitTokens: availablePromptTokens,
    truncatedComponents: Array.from(new Set(truncatedComponents)),
  };
}

export function applyEnvelopePatches(
  envelope: TurnEnvelope,
  patches: EnvelopeSegmentPatch[],
): TurnEnvelope {
  let nextSegments = [...envelope.segments];
  for (const patch of patches) {
    if (patch.operation === "append") {
      nextSegments.push({
        segmentId: `seg_${crypto.randomUUID().slice(0, 8)}`,
        stepId: envelope.stepId,
        component: patch.component,
        snapshotId: envelope.snapshotId,
        relPath: patch.relPath,
        operation: "append",
        content: patch.content,
        approxTokens: approxTokens(patch.content),
        truncated: false,
      });
    } else if (patch.operation === "replace") {
      nextSegments = nextSegments.map((seg) =>
        seg.component === patch.component && seg.relPath === patch.relPath
          ? {
              ...seg,
              operation: "replace",
              content: patch.content,
              approxTokens: approxTokens(patch.content),
            }
          : seg,
      );
    } else if (patch.operation === "filter") {
      nextSegments = nextSegments.filter(
        (seg) => !(seg.component === patch.component && seg.relPath === patch.relPath),
      );
    }
  }

  return {
    ...envelope,
    segments: nextSegments,
    totalApproxTokens: nextSegments.reduce((sum, s) => sum + s.approxTokens, 0),
  };
}

const SLOT_TAG: Record<ComponentKey, string> = {
  system_prompt: "c1:system_prompt",
  guardrails: "c2:guardrails",
  memory: "c3:memory",
  tool_guidance: "c4:tool_guidance",
  subagents: "c5:subagents",
  skills: "c6:skills",
  scripts: "c7:scripts",
  plugins: "c8:plugins",
};

export function projectEnvelopeToMessages(
  envelope: TurnEnvelope,
  history: ChatMessage[],
  currentMessages: ChatMessage[],
): ChatMessage[] {
  const systemBody = envelope.segments
    .map((seg) => `### [${SLOT_TAG[seg.component]}] (${seg.relPath})\n${seg.content}`)
    .join("\n\n");

  const messages: ChatMessage[] = [];
  if (systemBody.trim() !== "") {
    messages.push({ role: "system", content: systemBody });
  }
  messages.push(...history, ...currentMessages);
  return messages;
}
