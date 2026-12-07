import path from "node:path";
import type { SnapshotWithFiles } from "../../shared/types.js";
import { parseFrontmatter } from "./frontmatter.js";

export interface ResolvedSubagent {
  name: string;
  description: string;
  relPath: string;
  instructions: string;
}

export function resolveSubagentDefinition(
  snapshot: SnapshotWithFiles,
  subagentName: string,
): ResolvedSubagent | null {
  for (const file of snapshot.files.subagents) {
    if (!file.relPath.endsWith("AGENT.md")) {
      continue;
    }
    const dirName = path.posix.basename(path.posix.dirname(file.relPath));
    const { attributes, body } = parseFrontmatter(file.content);
    const resolvedName = attributes.name || dirName;
    if (resolvedName === subagentName || dirName === subagentName) {
      return {
        name: resolvedName,
        description: attributes.description || "Delegated subagent role",
        relPath: file.relPath,
        instructions: body,
      };
    }
  }
  return null;
}

export function resolveSkillDefinition(
  snapshot: SnapshotWithFiles,
  skillName: string,
): { name: string; relPath: string; body: string; scripts: string[] } | null {
  for (const file of snapshot.files.skills) {
    if (!file.relPath.endsWith("SKILL.md")) {
      continue;
    }
    const dirName = path.posix.basename(path.posix.dirname(file.relPath));
    const { attributes, body } = parseFrontmatter(file.content);
    const resolvedName = attributes.name || dirName;
    if (resolvedName === skillName || dirName === skillName) {
      const skillDir = path.posix.dirname(file.relPath);
      const scripts = snapshot.files.skills
        .filter((f) => f.relPath.startsWith(`${skillDir}/scripts/`))
        .map((f) => f.relPath);
      return { name: resolvedName, relPath: file.relPath, body, scripts };
    }
  }
  return null;
}
