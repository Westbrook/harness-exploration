import type { ComponentKey, SnapshotWithFiles } from "../../shared/types.js";
import type { ModelToolDefinition } from "../model/model-client.js";

export type BuiltinToolName =
  | "read_memory"
  | "write_memory"
  | "load_skill"
  | "run_script"
  | "run_subagent";

export const TOOL_COMPONENT_MAP: Record<BuiltinToolName, ComponentKey> = {
  read_memory: "memory",
  write_memory: "memory",
  load_skill: "skills",
  run_script: "scripts",
  run_subagent: "subagents",
};

export function isBuiltinToolName(name: string): name is BuiltinToolName {
  return Object.hasOwn(TOOL_COMPONENT_MAP, name);
}

export function buildToolDefinitions(
  snapshot: SnapshotWithFiles,
  options?: { allowWriteMemory?: boolean; allowSubagents?: boolean },
): ModelToolDefinition[] {
  const disabled = new Set<ComponentKey>(snapshot.disabledComponents);
  const tools: ModelToolDefinition[] = [];

  if (!disabled.has("memory")) {
    tools.push({
      type: "function",
      function: {
        name: "read_memory",
        description: "Read structured entries from LongTermMEMORY.md for the current run.",
        parameters: { type: "object", properties: {} },
      },
    });
    if (options?.allowWriteMemory !== false) {
      tools.push({
        type: "function",
        function: {
          name: "write_memory",
          description: "Append a new entry or replace an existing entry in LongTermMEMORY.md.",
          parameters: {
            type: "object",
            required: ["mode", "content"],
            properties: {
              mode: { type: "string", description: "Write mode", enum: ["append", "replace"] },
              content: { type: "string", description: "Fact or note to persist in memory" },
              entryId: {
                type: "string",
                description: "Target entry ID (required when mode is replace)",
              },
            },
          },
        },
      });
    }
  }

  if (!disabled.has("skills") && snapshot.files.skills.length > 0) {
    tools.push({
      type: "function",
      function: {
        name: "load_skill",
        description: "Load the full body of a named skill from skills/<name>/SKILL.md.",
        parameters: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", description: "Skill name from the skills index" },
          },
        },
      },
    });
  }

  if (!disabled.has("scripts") && snapshot.files.scripts.length > 0) {
    tools.push({
      type: "function",
      function: {
        name: "run_script",
        description: "Execute a Python helper script from scripts/<name>.py.",
        parameters: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", description: "Script filename (e.g. word_stats.py)" },
            args: {
              type: "array",
              description: "Optional CLI arguments",
              items: { type: "string" },
            },
            stdin: { type: "string", description: "Optional stdin text" },
          },
        },
      },
    });
  }

  if (
    !disabled.has("subagents") &&
    options?.allowSubagents !== false &&
    snapshot.files.subagents.length > 0
  ) {
    tools.push({
      type: "function",
      function: {
        name: "run_subagent",
        description: "Delegate a focused subtask to a named subagent in an isolated child context.",
        parameters: {
          type: "object",
          required: ["name", "task"],
          properties: {
            name: { type: "string", description: "Subagent name from the subagents index" },
            task: { type: "string", description: "Self-contained subtask instructions" },
          },
        },
      },
    });
  }

  return tools;
}

export function validateToolArgs(
  toolName: string,
  args: Record<string, unknown>,
): { ok: true } | { ok: false; error: string } {
  if (!isBuiltinToolName(toolName)) {
    return { ok: false, error: `Unknown tool "${toolName}"` };
  }
  switch (toolName) {
    case "read_memory":
      return { ok: true };
    case "write_memory": {
      const mode = args.mode;
      const content = args.content;
      if (mode !== "append" && mode !== "replace") {
        return { ok: false, error: 'write_memory requires mode: "append" | "replace"' };
      }
      if (typeof content !== "string" || content.trim() === "") {
        return { ok: false, error: "write_memory requires non-empty string content" };
      }
      if (mode === "replace" && (typeof args.entryId !== "string" || args.entryId.trim() === "")) {
        return { ok: false, error: 'write_memory mode "replace" requires string entryId' };
      }
      return { ok: true };
    }
    case "load_skill":
      if (typeof args.name !== "string" || args.name.trim() === "") {
        return { ok: false, error: "load_skill requires non-empty string name" };
      }
      return { ok: true };
    case "run_script":
      if (typeof args.name !== "string" || args.name.trim() === "") {
        return { ok: false, error: "run_script requires non-empty string name" };
      }
      if (
        args.args !== undefined &&
        (!Array.isArray(args.args) || !args.args.every((a) => typeof a === "string"))
      ) {
        return { ok: false, error: "run_script args must be an array of strings" };
      }
      if (args.stdin !== undefined && typeof args.stdin !== "string") {
        return { ok: false, error: "run_script stdin must be a string" };
      }
      return { ok: true };
    case "run_subagent":
      if (typeof args.name !== "string" || args.name.trim() === "") {
        return { ok: false, error: "run_subagent requires non-empty string name" };
      }
      if (typeof args.task !== "string" || args.task.trim() === "") {
        return { ok: false, error: "run_subagent requires non-empty string task" };
      }
      return { ok: true };
  }
}
