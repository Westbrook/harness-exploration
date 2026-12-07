import crypto from "node:crypto";
import path from "node:path";
import type {
  ComponentBudgetConfig,
  RunRecord,
  SnapshotWithFiles,
  TurnRecord,
} from "../../shared/types.js";
import type { ServerConfig } from "../config.js";
import { materialiseRun } from "../materialiser/harness2-materialiser.js";
import type { ActiveRunGuard } from "../model/active-run-guard.js";
import type { ChatMessage, ModelClient } from "../model/model-client.js";
import type { SnapshotStore } from "../storage/snapshot-store.js";
import type { TrajectoryLogger } from "../telemetry/trajectory-logger.js";
import {
  applyEnvelopePatches,
  assembleTurnEnvelope,
  BudgetOverflowError,
  projectEnvelopeToMessages,
} from "./envelope.js";
import { MarkdownMemoryStore, type MemoryStore } from "./memory-store.js";
import { PluginWorkerHost } from "./plugin-worker-host.js";
import { LocalScriptRunner, type ScriptRunner } from "./script-runner.js";
import { resolveSkillDefinition, resolveSubagentDefinition } from "./subagent-runner.js";
import {
  buildToolDefinitions,
  isBuiltinToolName,
  TOOL_COMPONENT_MAP,
  validateToolArgs,
} from "./tools.js";

export interface TurnEngineDependencies {
  config: ServerConfig;
  store: SnapshotStore;
  logger: TrajectoryLogger;
  modelClient: ModelClient;
  activeRunGuard: ActiveRunGuard;
  createScriptRunner?: (scriptsRoot: string, workspaceDir: string) => ScriptRunner;
  createMemoryStore?: (memoryFilePath: string) => MemoryStore;
}

interface LoopContext {
  run: RunRecord;
  snapshot: SnapshotWithFiles;
  turnId: string;
  parentStepId: string | null;
  depth: number;
  isSubagent: boolean;
  overrideSystemPrompt?: string;
  history: ChatMessage[];
  userMessage: string;
  memoryStore: MemoryStore;
  scriptRunner: ScriptRunner;
  pluginHost: PluginWorkerHost;
  stepCounter: { total: number };
  signal: AbortSignal;
}

export class TurnEngine {
  readonly #deps: TurnEngineDependencies;

  constructor(deps: TurnEngineDependencies) {
    this.#deps = deps;
  }

  async executeTurn(runId: string, userMessage: string): Promise<TurnRecord> {
    const run = this.#deps.store.getRun(runId);
    if (!run) {
      throw new Error(`Run not found: ${runId}`);
    }
    const snapshot = this.#deps.store.getSnapshotWithFiles(run.snapshotId);
    if (!snapshot) {
      throw new Error(`Snapshot not found: ${run.snapshotId}`);
    }

    const controller = this.#deps.activeRunGuard.acquire(runId);
    const paths = materialiseRun(this.#deps.config.dataDir, snapshot, run.runId);
    const memoryStore = this.#deps.createMemoryStore
      ? this.#deps.createMemoryStore(paths.deltaMemoryPath)
      : new MarkdownMemoryStore(paths.deltaMemoryPath);
    const scriptRunner = this.#deps.createScriptRunner
      ? this.#deps.createScriptRunner(path.join(paths.treeDir, "scripts"), paths.deltaWorkspaceDir)
      : new LocalScriptRunner({
          scriptsRoot: path.join(paths.treeDir, "scripts"),
          workspaceDir: paths.deltaWorkspaceDir,
          timeoutMs: this.#deps.config.scriptTimeoutMs,
          maxOutputBytes: this.#deps.config.scriptMaxOutputBytes,
        });
    const pluginHost = new PluginWorkerHost(
      path.join(paths.treeDir, "plugin"),
      this.#deps.config.pluginTimeoutMs,
    );

    const priorTurns = this.#deps.store.listTurns(run.runId);
    const history: ChatMessage[] = [];
    for (const t of priorTurns) {
      if (t.status === "completed") {
        history.push({ role: "user", content: t.userMessage });
        if (t.assistantMessage) {
          history.push({ role: "assistant", content: t.assistantMessage });
        }
      }
    }

    const memoryShaBefore = await memoryStore.hash();
    const turn = this.#deps.store.createTurn({
      runId: run.runId,
      userMessage,
      memoryShaBefore,
    });
    this.#deps.store.updateRunStatus(run.runId, "running", false);

    this.#deps.logger.append({
      runId: run.runId,
      turnId: turn.turnId,
      stepId: `step_init`,
      snapshotId: snapshot.snapshotId,
      eventType: "run_started",
      component: "system",
      payload: {
        modelTag: run.modelTag,
        config: run.config,
        disabledComponents: snapshot.disabledComponents,
        memoryShaBefore,
      },
    });

    const timeoutTimer = setTimeout(() => {
      controller.abort();
    }, run.config.turnTimeoutMs);

    try {
      const result = await this.#runLoop({
        run,
        snapshot,
        turnId: turn.turnId,
        parentStepId: null,
        depth: 0,
        isSubagent: false,
        history,
        userMessage,
        memoryStore,
        scriptRunner,
        pluginHost,
        stepCounter: { total: 0 },
        signal: controller.signal,
      });

      const memoryShaAfter = await memoryStore.hash();
      if (memoryShaAfter !== memoryShaBefore) {
        this.#deps.logger.append({
          runId: run.runId,
          turnId: turn.turnId,
          stepId: "step_memory_commit",
          snapshotId: snapshot.snapshotId,
          eventType: "memory_updated",
          component: "memory",
          payload: { memoryShaBefore, memoryShaAfter },
        });
      }

      this.#deps.store.updateTurn(turn.turnId, {
        assistantMessage: result.content,
        memoryShaAfter,
        status: "completed",
      });
      this.#deps.store.updateRunStatus(run.runId, "completed", true);
      this.#deps.logger.append({
        runId: run.runId,
        turnId: turn.turnId,
        stepId: "step_finish",
        snapshotId: snapshot.snapshotId,
        eventType: "run_finished",
        component: "system",
        payload: { assistantMessage: result.content, totalSteps: result.stepsUsed },
      });
    } catch (err) {
      const isAborted = controller.signal.aborted;
      const errMsg = err instanceof Error ? err.message : String(err);
      const memoryShaAfter = await memoryStore.hash();
      this.#deps.store.updateTurn(turn.turnId, {
        assistantMessage: null,
        memoryShaAfter,
        status: isAborted ? "cancelled" : "error",
      });
      this.#deps.store.updateRunStatus(run.runId, isAborted ? "cancelled" : "error", true);

      if (err instanceof BudgetOverflowError) {
        this.#deps.logger.append({
          runId: run.runId,
          turnId: turn.turnId,
          stepId: "step_overflow",
          snapshotId: snapshot.snapshotId,
          eventType: "budget_overflow",
          component: "system_prompt",
          secondaryComponent: "guardrails",
          payload: {
            pinnedTokens: err.pinnedTokens,
            availableTokens: err.availableTokens,
            message: err.message,
          },
        });
      }

      this.#deps.logger.append({
        runId: run.runId,
        turnId: turn.turnId,
        stepId: "step_error",
        snapshotId: snapshot.snapshotId,
        eventType: "run_error",
        component: "system",
        payload: { message: errMsg, cancelled: isAborted },
      });
    } finally {
      clearTimeout(timeoutTimer);
      await pluginHost.dispose();
      this.#deps.activeRunGuard.release(run.runId);
    }

    const updated = this.#deps.store.listTurns(run.runId).find((t) => t.turnId === turn.turnId);
    return updated ?? turn;
  }

  async #runLoop(
    ctx: LoopContext,
  ): Promise<{ content: string; stepsUsed: number; tokensUsed: number }> {
    const cfg: ComponentBudgetConfig = ctx.run.config;
    const currentMessages: ChatMessage[] = [{ role: "user", content: ctx.userMessage }];
    const tools = buildToolDefinitions(ctx.snapshot, {
      allowWriteMemory: !ctx.isSubagent,
      allowSubagents: ctx.depth < cfg.maxSubagentDepth,
    });

    let stepsUsed = 0;
    let tokensUsed = 0;

    for (let iter = 0; iter < cfg.maxToolIterations; iter++) {
      if (ctx.signal.aborted) {
        throw new Error("Turn cancelled");
      }
      if (ctx.stepCounter.total >= cfg.maxTotalStepsPerTurn) {
        throw new Error(`Global step ceiling reached (${cfg.maxTotalStepsPerTurn})`);
      }

      ctx.stepCounter.total += 1;
      stepsUsed += 1;
      const stepId = `step_${ctx.stepCounter.total}_${crypto.randomUUID().slice(0, 6)}`;

      const liveMemory = await ctx.memoryStore.exportMarkdown();
      let envelope = assembleTurnEnvelope({
        runId: ctx.run.runId,
        turnId: ctx.turnId,
        stepId,
        snapshot: ctx.snapshot,
        numCtx: cfg.numCtx,
        liveMemoryMarkdown: liveMemory,
        overrideSystemPrompt: ctx.overrideSystemPrompt,
        excludeSubagents: ctx.depth >= cfg.maxSubagentDepth,
      });

      // c8: beforeAssemble (parent turn only so child turns never mutate parent envelope)
      if (!ctx.isSubagent) {
        const beforeAssemble = await ctx.pluginHost.dispatch("beforeAssemble", {
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          segments: envelope.segments,
        });
        for (const trace of beforeAssemble.traces) {
          this.#deps.logger.append({
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            parentStepId: ctx.parentStepId,
            snapshotId: ctx.snapshot.snapshotId,
            eventType: "plugin_hook",
            component: "plugins",
            payload: { hook: "beforeAssemble", ...trace },
          });
        }
        if (beforeAssemble.patches.length > 0) {
          envelope = applyEnvelopePatches(envelope, beforeAssemble.patches);
        }
        if (beforeAssemble.veto) {
          throw new Error(
            `Plugin "${beforeAssemble.veto.pluginName}" vetoed turn assembly: ${beforeAssemble.veto.reason}`,
          );
        }
      }

      for (const comp of envelope.truncatedComponents) {
        this.#deps.logger.append({
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          parentStepId: ctx.parentStepId,
          snapshotId: ctx.snapshot.snapshotId,
          eventType: "budget_truncated",
          component: comp,
          payload: { budgetLimitTokens: envelope.budgetLimitTokens },
        });
      }

      this.#deps.logger.append({
        runId: ctx.run.runId,
        turnId: ctx.turnId,
        stepId,
        parentStepId: ctx.parentStepId,
        snapshotId: ctx.snapshot.snapshotId,
        eventType: "envelope_assembled",
        component: "system",
        payload: {
          totalApproxTokens: envelope.totalApproxTokens,
          budgetLimitTokens: envelope.budgetLimitTokens,
          offered: envelope.offered,
          segments: envelope.segments.map((s) => ({
            segmentId: s.segmentId,
            component: s.component,
            relPath: s.relPath,
            operation: s.operation,
            approxTokens: s.approxTokens,
            truncated: s.truncated,
            preview: s.content.slice(0, 600),
          })),
        },
      });

      const messages = projectEnvelopeToMessages(envelope, ctx.history, currentMessages);
      this.#deps.logger.append({
        runId: ctx.run.runId,
        turnId: ctx.turnId,
        stepId,
        parentStepId: ctx.parentStepId,
        snapshotId: ctx.snapshot.snapshotId,
        eventType: "model_request",
        component: "system",
        payload: {
          model: ctx.run.modelTag,
          numCtx: cfg.numCtx,
          messageCount: messages.length,
          toolNames: tools.map((t) => t.function.name),
        },
      });

      const response = await this.#deps.modelClient.chat({
        model: ctx.run.modelTag,
        messages,
        tools,
        numCtx: cfg.numCtx,
        signal: ctx.signal,
      });

      tokensUsed += response.metrics.promptEvalCount + response.metrics.evalCount;
      this.#deps.logger.append({
        runId: ctx.run.runId,
        turnId: ctx.turnId,
        stepId,
        parentStepId: ctx.parentStepId,
        snapshotId: ctx.snapshot.snapshotId,
        eventType: "model_response",
        component: "system",
        payload: {
          contentPreview: response.content.slice(0, 800),
          toolCallCount: response.toolCalls.length,
          approxPromptTokens: envelope.totalApproxTokens,
          metrics: response.metrics,
        },
      });

      if (!ctx.isSubagent) {
        const afterModel = await ctx.pluginHost.dispatch("afterModelResponse", {
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          content: response.content,
          toolCallCount: response.toolCalls.length,
        });
        for (const trace of afterModel.traces) {
          this.#deps.logger.append({
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            parentStepId: ctx.parentStepId,
            snapshotId: ctx.snapshot.snapshotId,
            eventType: "plugin_hook",
            component: "plugins",
            payload: { hook: "afterModelResponse", ...trace },
          });
        }
        if (afterModel.veto) {
          throw new Error(
            `Plugin "${afterModel.veto.pluginName}" vetoed model response: ${afterModel.veto.reason}`,
          );
        }
      }

      if (response.toolCalls.length === 0) {
        return { content: response.content, stepsUsed, tokensUsed };
      }

      currentMessages.push({
        role: "assistant",
        content: response.content,
        tool_calls: response.toolCalls,
      });

      let repairRetriesThisStep = 0;

      for (const tc of response.toolCalls) {
        const toolName = tc.function.name;
        const args = tc.function.arguments;
        const targetComp = isBuiltinToolName(toolName)
          ? TOOL_COMPONENT_MAP[toolName]
          : "tool_guidance";

        const validation = validateToolArgs(toolName, args);
        if (!validation.ok) {
          repairRetriesThisStep += 1;
          this.#deps.logger.append({
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            parentStepId: ctx.parentStepId,
            snapshotId: ctx.snapshot.snapshotId,
            eventType: "tool_call_invalid",
            component: "tool_guidance",
            secondaryComponent: targetComp,
            payload: { toolName, args, error: validation.error, retry: repairRetriesThisStep },
          });
          currentMessages.push({
            role: "tool",
            content: JSON.stringify({ error: validation.error }),
          });
          if (repairRetriesThisStep > cfg.maxToolRepairRetries) {
            throw new Error(`Exceeded tool-call repair retries (${cfg.maxToolRepairRetries})`);
          }
          continue;
        }

        // c8: beforeToolCall (runs for both parent and subagent tool calls in veto mode)
        const beforeTool = await ctx.pluginHost.dispatch("beforeToolCall", {
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          toolName,
          args,
        });
        for (const trace of beforeTool.traces) {
          this.#deps.logger.append({
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            parentStepId: ctx.parentStepId,
            snapshotId: ctx.snapshot.snapshotId,
            eventType: "plugin_hook",
            component: "plugins",
            payload: { hook: "beforeToolCall", toolName, ...trace },
          });
        }
        if (beforeTool.veto) {
          const vetoPayload = {
            vetoed: true,
            plugin: beforeTool.veto.pluginName,
            reason: beforeTool.veto.reason,
          };
          this.#deps.logger.append({
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            parentStepId: ctx.parentStepId,
            snapshotId: ctx.snapshot.snapshotId,
            eventType: "tool_executed",
            component: targetComp,
            secondaryComponent: "plugins",
            payload: { toolName, args, output: vetoPayload },
          });
          currentMessages.push({ role: "tool", content: JSON.stringify(vetoPayload) });
          continue;
        }

        const toolOutput = await this.#dispatchTool(ctx, stepId, toolName, args);

        this.#deps.logger.append({
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          parentStepId: ctx.parentStepId,
          snapshotId: ctx.snapshot.snapshotId,
          eventType: "tool_executed",
          component: targetComp,
          payload: { toolName, args, output: toolOutput },
        });

        if (!ctx.isSubagent) {
          const afterTool = await ctx.pluginHost.dispatch("afterToolCall", {
            runId: ctx.run.runId,
            turnId: ctx.turnId,
            stepId,
            toolName,
            args,
            output: toolOutput,
          });
          for (const trace of afterTool.traces) {
            this.#deps.logger.append({
              runId: ctx.run.runId,
              turnId: ctx.turnId,
              stepId,
              parentStepId: ctx.parentStepId,
              snapshotId: ctx.snapshot.snapshotId,
              eventType: "plugin_hook",
              component: "plugins",
              payload: { hook: "afterToolCall", toolName, ...trace },
            });
          }
        }

        currentMessages.push({ role: "tool", content: JSON.stringify(toolOutput) });
      }
    }

    throw new Error(`Exceeded max tool iterations per turn (${cfg.maxToolIterations})`);
  }

  async #dispatchTool(
    ctx: LoopContext,
    stepId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    switch (toolName) {
      case "read_memory":
        return await ctx.memoryStore.read();

      case "write_memory": {
        if (ctx.isSubagent) {
          return { error: "Subagents have read-only access to LongTermMEMORY.md" };
        }
        const mode = args.mode as "append" | "replace";
        const content = args.content as string;
        if (mode === "append") {
          return await ctx.memoryStore.append(content);
        }
        return await ctx.memoryStore.replace(args.entryId as string, content);
      }

      case "load_skill": {
        const skill = resolveSkillDefinition(ctx.snapshot, args.name as string);
        if (!skill) {
          return { error: `Skill not found: ${String(args.name)}` };
        }
        return skill;
      }

      case "run_script": {
        const result = await ctx.scriptRunner.run(
          {
            scriptRelPath: args.name as string,
            args: args.args as string[] | undefined,
            stdin: args.stdin as string | undefined,
          },
          ctx.signal,
        );
        return result;
      }

      case "run_subagent": {
        const name = args.name as string;
        const task = args.task as string;
        if (ctx.depth >= ctx.run.config.maxSubagentDepth) {
          return {
            error: `Subagent recursion depth limit reached (${ctx.run.config.maxSubagentDepth})`,
          };
        }
        const def = resolveSubagentDefinition(ctx.snapshot, name);
        if (!def) {
          return { error: `Subagent not found: ${name}` };
        }

        this.#deps.logger.append({
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          parentStepId: ctx.parentStepId,
          snapshotId: ctx.snapshot.snapshotId,
          eventType: "subagent_started",
          component: "subagents",
          payload: { name: def.name, task, depth: ctx.depth + 1 },
        });

        const childResult = await this.#runLoop({
          ...ctx,
          parentStepId: stepId,
          depth: ctx.depth + 1,
          isSubagent: true,
          overrideSystemPrompt: def.instructions,
          history: [],
          userMessage: task,
        });

        this.#deps.logger.append({
          runId: ctx.run.runId,
          turnId: ctx.turnId,
          stepId,
          parentStepId: ctx.parentStepId,
          snapshotId: ctx.snapshot.snapshotId,
          eventType: "subagent_finished",
          component: "subagents",
          payload: {
            name: def.name,
            stepsUsed: childResult.stepsUsed,
            tokensUsed: childResult.tokensUsed,
            outputPreview: childResult.content.slice(0, 600),
          },
        });

        return {
          output: childResult.content,
          stepId,
          tokensUsed: childResult.tokensUsed,
        };
      }

      default:
        return { error: `Unsupported tool: ${toolName}` };
    }
  }
}
