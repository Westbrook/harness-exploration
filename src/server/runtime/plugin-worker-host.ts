import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type {
  EnvelopeSegmentPatch,
  PluginAfterModelResponseInput,
  PluginAfterToolCallInput,
  PluginBeforeAssembleInput,
  PluginBeforeToolCallInput,
  PluginHookResult,
} from "../../shared/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type PluginHookName =
  | "beforeAssemble"
  | "beforeToolCall"
  | "afterToolCall"
  | "afterModelResponse";

export interface PluginTrace {
  pluginName: string;
  file: string;
  durationMs: number;
  result: PluginHookResult;
  error?: string;
}

export interface PluginDispatchOutcome {
  traces: PluginTrace[];
  veto?: { pluginName: string; reason: string };
  patches: EnvelopeSegmentPatch[];
}

interface WorkerResponse {
  id: number;
  traces: PluginTrace[];
  veto?: { pluginName: string; reason: string };
}

function resolveWorkerEntry(): string {
  const jsSibling = path.join(__dirname, "plugin-worker-entry.js");
  if (fs.existsSync(jsSibling)) {
    return jsSibling;
  }
  const tsSibling = path.join(__dirname, "plugin-worker-entry.ts");
  if (fs.existsSync(tsSibling)) {
    return tsSibling;
  }
  throw new Error("Unable to locate plugin-worker-entry.(js|ts)");
}

export class PluginWorkerHost {
  readonly #pluginDir: string;
  readonly #timeoutMs: number;
  #worker: Worker | null = null;
  #readyPromise: Promise<void> | null = null;
  #nextId = 1;
  #hasPlugins = false;

  constructor(pluginDir: string, timeoutMs: number) {
    this.#pluginDir = pluginDir;
    this.#timeoutMs = timeoutMs;
    if (fs.existsSync(pluginDir)) {
      const files = fs
        .readdirSync(pluginDir)
        .filter((f) => f.endsWith(".ts") || f.endsWith(".js") || f.endsWith(".mjs"));
      this.#hasPlugins = files.length > 0;
    }
  }

  async #ensureStarted(): Promise<Worker | null> {
    if (!this.#hasPlugins) {
      return null;
    }
    if (this.#worker && this.#readyPromise) {
      await this.#readyPromise;
      return this.#worker;
    }

    const entry = resolveWorkerEntry();
    const worker = new Worker(entry, {
      workerData: { pluginDir: this.#pluginDir },
      execArgv: ["--experimental-strip-types", "--no-warnings"],
    });
    this.#worker = worker;

    this.#readyPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        void this.dispose();
        reject(new Error(`Plugin worker failed to initialize within ${this.#timeoutMs}ms`));
      }, this.#timeoutMs);

      const onMsg = (msg: { ready?: boolean }): void => {
        if (msg.ready) {
          clearTimeout(timer);
          worker.off("message", onMsg);
          worker.off("error", onErr);
          resolve();
        }
      };
      const onErr = (err: Error): void => {
        clearTimeout(timer);
        worker.off("message", onMsg);
        reject(err);
      };
      worker.on("message", onMsg);
      worker.once("error", onErr);
    });

    await this.#readyPromise;
    return worker;
  }

  async dispatch(
    hook: "beforeAssemble",
    input: PluginBeforeAssembleInput,
  ): Promise<PluginDispatchOutcome>;
  async dispatch(
    hook: "beforeToolCall",
    input: PluginBeforeToolCallInput,
  ): Promise<PluginDispatchOutcome>;
  async dispatch(
    hook: "afterToolCall",
    input: PluginAfterToolCallInput,
  ): Promise<PluginDispatchOutcome>;
  async dispatch(
    hook: "afterModelResponse",
    input: PluginAfterModelResponseInput,
  ): Promise<PluginDispatchOutcome>;
  async dispatch(hook: PluginHookName, input: unknown): Promise<PluginDispatchOutcome> {
    const worker = await this.#ensureStarted();
    if (!worker) {
      return { traces: [], patches: [] };
    }

    const id = this.#nextId++;
    const response = await new Promise<WorkerResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.off("message", onMessage);
        worker.off("error", onError);
        void this.dispose();
        reject(new Error(`Plugin hook "${hook}" timed out after ${this.#timeoutMs}ms`));
      }, this.#timeoutMs);

      const onMessage = (msg: WorkerResponse): void => {
        if (msg.id === id) {
          clearTimeout(timer);
          worker.off("message", onMessage);
          worker.off("error", onError);
          resolve(msg);
        }
      };

      const onError = (err: Error): void => {
        clearTimeout(timer);
        worker.off("message", onMessage);
        void this.dispose();
        reject(err);
      };

      worker.on("message", onMessage);
      worker.once("error", onError);
      worker.postMessage({ id, hook, input });
    });

    const patches: EnvelopeSegmentPatch[] = [];
    for (const trace of response.traces) {
      if (trace.result && "transform" in trace.result && Array.isArray(trace.result.transform)) {
        patches.push(...trace.result.transform);
      }
    }

    return {
      traces: response.traces,
      veto: response.veto,
      patches,
    };
  }

  async dispose(): Promise<void> {
    const worker = this.#worker;
    this.#worker = null;
    this.#readyPromise = null;
    if (worker) {
      await worker.terminate();
    }
  }
}
