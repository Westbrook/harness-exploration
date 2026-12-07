import fs from "node:fs";
import path from "node:path";
import { COMPONENT_KEYS, type ComponentKey, type SnapshotWithFiles } from "../../shared/types.js";

export const OPENCODE_SURFACE_COMMIT = "6868817518876de8fd170c6a8354daca273b6191";

export interface MaterialisedRunPaths {
  treeDir: string;
  deltaDir: string;
  deltaMemoryPath: string;
  deltaWorkspaceDir: string;
  trajectoryPath: string;
}

function normalizeRelPath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized === "" || normalized.split("/").includes("..")) {
    throw new Error(`Invalid relative path in snapshot manifest: "${relPath}"`);
  }
  return normalized;
}

function setReadOnlyRecursive(targetPath: string): void {
  const stat = fs.lstatSync(targetPath);
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(targetPath)) {
      setReadOnlyRecursive(path.join(targetPath, entry));
    }
    fs.chmodSync(targetPath, 0o555);
  } else if (stat.isFile()) {
    fs.chmodSync(targetPath, 0o444);
  }
}

export function materialiseRun(
  dataDir: string,
  snapshot: SnapshotWithFiles,
  runId: string,
): MaterialisedRunPaths {
  const runRoot = path.join(dataDir, "runs", runId);
  const stagingDir = path.join(runRoot, ".staging");
  const treeDir = path.join(runRoot, "tree");
  const deltaDir = path.join(runRoot, "delta");
  const deltaWorkspaceDir = path.join(deltaDir, "workspace");
  const deltaMemoryPath = path.join(deltaDir, "LongTermMEMORY.md");
  const trajectoryPath = path.join(runRoot, "trajectory.jsonl");

  fs.mkdirSync(runRoot, { recursive: true });

  if (!fs.existsSync(treeDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.mkdirSync(stagingDir, { recursive: true });

    const disabled = new Set<ComponentKey>(snapshot.disabledComponents);
    let initialMemoryContent = "";

    for (const key of COMPONENT_KEYS) {
      if (disabled.has(key)) {
        continue;
      }
      for (const file of snapshot.files[key]) {
        const rel = normalizeRelPath(file.relPath);
        const dest = path.join(stagingDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, file.content, "utf8");
        if (key === "memory" && rel === "LongTermMEMORY.md") {
          initialMemoryContent = file.content;
        }
      }
    }

    // Ensure OPENCODE_SURFACE directories exist cleanly in tree
    for (const dir of ["tool_descriptions", "sub_agents", "skills", "scripts", "plugin"]) {
      fs.mkdirSync(path.join(stagingDir, dir), { recursive: true });
    }

    setReadOnlyRecursive(stagingDir);
    fs.renameSync(stagingDir, treeDir);

    fs.mkdirSync(deltaWorkspaceDir, { recursive: true });
    if (!fs.existsSync(deltaMemoryPath)) {
      fs.writeFileSync(deltaMemoryPath, initialMemoryContent, "utf8");
    }
  } else {
    fs.mkdirSync(deltaWorkspaceDir, { recursive: true });
  }

  if (!fs.existsSync(trajectoryPath)) {
    fs.writeFileSync(trajectoryPath, "", "utf8");
  }

  return {
    treeDir,
    deltaDir,
    deltaMemoryPath,
    deltaWorkspaceDir,
    trajectoryPath,
  };
}
