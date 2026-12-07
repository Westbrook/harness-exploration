import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
import type { HarnessPlugin, PluginHookResult } from "../../shared/types.js";

interface WorkerInitData {
  pluginDir: string;
}

type HookName = "beforeAssemble" | "beforeToolCall" | "afterToolCall" | "afterModelResponse";

interface WorkerRequest {
  id: number;
  hook: HookName;
  input: unknown;
}

interface PluginTraceEntry {
  pluginName: string;
  file: string;
  durationMs: number;
  result: PluginHookResult;
  error?: string;
}

interface WorkerResponse {
  id: number;
  traces: PluginTraceEntry[];
  veto?: { pluginName: string; reason: string };
}

function deepFreeze<T>(obj: T): T {
  if (obj !== null && typeof obj === "object") {
    Object.freeze(obj);
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value);
    }
  }
  return obj;
}

async function loadPlugins(
  pluginDir: string,
): Promise<Array<{ file: string; plugin: HarnessPlugin }>> {
  if (!fs.existsSync(pluginDir)) {
    return [];
  }
  const files = fs
    .readdirSync(pluginDir)
    .filter((f) => f.endsWith(".ts") || f.endsWith(".js") || f.endsWith(".mjs"))
    .sort((a, b) => a.localeCompare(b));

  const loaded: Array<{ file: string; plugin: HarnessPlugin }> = [];
  for (const file of files) {
    const abs = path.join(pluginDir, file);
    const mod = (await import(pathToFileURL(abs).href)) as { default?: HarnessPlugin };
    if (mod.default && typeof mod.default.name === "string") {
      loaded.push({ file, plugin: mod.default });
    }
  }
  return loaded;
}

async function main(): Promise<void> {
  const port = parentPort;
  if (!port) {
    throw new Error("plugin-worker-entry must run inside worker_threads");
  }
  const init = workerData as WorkerInitData;
  const plugins = await loadPlugins(init.pluginDir);

  port.postMessage({ ready: true, pluginCount: plugins.length });

  port.on("message", async (msg: WorkerRequest) => {
    const traces: PluginTraceEntry[] = [];
    let veto: { pluginName: string; reason: string } | undefined;

    for (const { file, plugin } of plugins) {
      const fn = plugin[msg.hook] as
        | ((input: unknown) => Promise<PluginHookResult> | PluginHookResult)
        | undefined;
      if (!fn) {
        continue;
      }
      const start = Date.now();
      try {
        const frozenInput = deepFreeze(structuredClone(msg.input));
        const result = await fn(frozenInput);
        traces.push({
          pluginName: plugin.name,
          file,
          durationMs: Date.now() - start,
          result,
        });
        if (result && "veto" in result && result.veto) {
          veto = { pluginName: plugin.name, reason: result.reason };
          break;
        }
      } catch (err) {
        traces.push({
          pluginName: plugin.name,
          file,
          durationMs: Date.now() - start,
          result: undefined,
          error: err instanceof Error ? err.stack || err.message : String(err),
        });
      }
    }

    const response: WorkerResponse = { id: msg.id, traces, ...(veto ? { veto } : {}) };
    port.postMessage(response);
  });
}

void main();
