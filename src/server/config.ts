import path from "node:path";
import type { ComponentBudgetConfig, RunConfigOverrides } from "../shared/types.js";

export type ModelClientMode = "ollama" | "stub";

export interface ServerConfig {
  readonly port: number;
  readonly dataDir: string;
  readonly ollamaBaseUrl: string;
  readonly ollamaModel: string;
  readonly modelClientMode: ModelClientMode;
  readonly defaults: ComponentBudgetConfig;
  readonly ceilings: ComponentBudgetConfig;
  readonly scriptTimeoutMs: number;
  readonly scriptMaxOutputBytes: number;
  readonly pluginTimeoutMs: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name}: expected positive integer, received "${raw}"`);
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = parsePositiveInt(env.PORT, 3000, "PORT");
  const dataDir = path.resolve(env.DATA_DIR?.trim() || "./data");
  const ollamaBaseUrl = (env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434").replace(
    /\/+$/,
    "",
  );
  const rawMode = (env.MODEL_CLIENT_MODE?.trim() || "ollama").toLowerCase();
  if (rawMode !== "ollama" && rawMode !== "stub") {
    throw new Error(
      `Invalid MODEL_CLIENT_MODE: expected "ollama" or "stub", received "${rawMode}"`,
    );
  }
  const modelClientMode: ModelClientMode = rawMode;

  const ollamaModel = env.OLLAMA_MODEL?.trim() || (modelClientMode === "stub" ? "stub-model" : "");
  if (modelClientMode === "ollama" && ollamaModel === "") {
    throw new Error("OLLAMA_MODEL is required when MODEL_CLIENT_MODE=ollama");
  }

  const numCtx = parsePositiveInt(env.OLLAMA_NUM_CTX, 8192, "OLLAMA_NUM_CTX");

  const defaults: ComponentBudgetConfig = {
    numCtx,
    maxToolIterations: 8,
    maxToolRepairRetries: 2,
    maxSubagentDepth: 2,
    maxTotalStepsPerTurn: 16,
    turnTimeoutMs: 120_000,
  };

  const ceilings: ComponentBudgetConfig = {
    numCtx: Math.max(numCtx, 32_768),
    maxToolIterations: 16,
    maxToolRepairRetries: 4,
    maxSubagentDepth: 3,
    maxTotalStepsPerTurn: 32,
    turnTimeoutMs: 300_000,
  };

  return Object.freeze({
    port,
    dataDir,
    ollamaBaseUrl,
    ollamaModel,
    modelClientMode,
    defaults,
    ceilings,
    scriptTimeoutMs: 10_000,
    scriptMaxOutputBytes: 65_536,
    pluginTimeoutMs: 2_000,
  });
}

export function clampRunConfig(
  defaults: ComponentBudgetConfig,
  ceilings: ComponentBudgetConfig,
  overrides?: RunConfigOverrides,
): ComponentBudgetConfig {
  const clamp = (val: number | undefined, def: number, max: number, min: number): number => {
    if (val === undefined || !Number.isFinite(val)) {
      return def;
    }
    return Math.min(Math.max(Math.floor(val), min), max);
  };

  return {
    numCtx: clamp(overrides?.numCtx, defaults.numCtx, ceilings.numCtx, 512),
    maxToolIterations: clamp(
      overrides?.maxToolIterations,
      defaults.maxToolIterations,
      ceilings.maxToolIterations,
      1,
    ),
    maxToolRepairRetries: clamp(
      overrides?.maxToolRepairRetries,
      defaults.maxToolRepairRetries,
      ceilings.maxToolRepairRetries,
      0,
    ),
    maxSubagentDepth: clamp(
      overrides?.maxSubagentDepth,
      defaults.maxSubagentDepth,
      ceilings.maxSubagentDepth,
      0,
    ),
    maxTotalStepsPerTurn: clamp(
      overrides?.maxTotalStepsPerTurn,
      defaults.maxTotalStepsPerTurn,
      ceilings.maxTotalStepsPerTurn,
      1,
    ),
    turnTimeoutMs: clamp(
      overrides?.turnTimeoutMs,
      defaults.turnTimeoutMs,
      ceilings.turnTimeoutMs,
      1_000,
    ),
  };
}
