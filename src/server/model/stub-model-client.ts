import type {
  ModelChatRequest,
  ModelChatResponse,
  ModelClient,
  ModelPreflightResult,
} from "./model-client.js";

/**
 * Deterministic stub ModelClient used when MODEL_CLIENT_MODE=stub (Vitest & Playwright).
 * Responds predictably to starter prompts and test scenarios so all 8 components can be
 * exercised without a live Ollama server.
 */
export class StubModelClient implements ModelClient {
  async preflight(): Promise<ModelPreflightResult> {
    return { ok: true };
  }

  async chat(request: ModelChatRequest): Promise<ModelChatResponse> {
    if (request.signal?.aborted) {
      throw new Error("Turn aborted");
    }

    const systemMsg = request.messages.find((m) => m.role === "system")?.content ?? "";
    const lastUser = [...request.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const toolMessages = request.messages.filter((m) => m.role === "tool");
    const promptEvalCount = Math.ceil(
      request.messages.reduce((sum, m) => sum + m.content.length, 0) / 4,
    );

    const hasTool = (name: string): boolean => request.tools.some((t) => t.function.name === name);
    const lower = lastUser.toLowerCase();

    // Slow cancellation scenario for CUJ 3
    if (lower.includes("[slow-cancel]")) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 5_000);
        request.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new Error("Turn aborted"));
          },
          { once: true },
        );
      });
    }

    // Malformed tool-call repair scenario for CUJ 3
    if (lower.includes("[malformed-tool]") && toolMessages.length === 0 && hasTool("run_script")) {
      return {
        content: "",
        toolCalls: [
          {
            function: {
              name: "run_script",
              arguments: { wrong_field: 123 },
            },
          },
        ],
        metrics: {
          loadDurationNs: 1_000_000,
          promptEvalCount,
          evalCount: 24,
          doneReason: "tool_calls",
        },
      };
    }

    // Plugin veto scenario
    if (
      (lower.includes("[secret-arg]") || lower.includes("bearer ")) &&
      toolMessages.length === 0 &&
      hasTool("run_script")
    ) {
      return {
        content: "",
        toolCalls: [
          {
            function: {
              name: "run_script",
              arguments: {
                name: "word_stats.py",
                args: ["--token", "Bearer sk-secret-token-123456"],
              },
            },
          },
        ],
        metrics: {
          loadDurationNs: 1_000_000,
          promptEvalCount,
          evalCount: 28,
          doneReason: "tool_calls",
        },
      };
    }

    // Full L4 scenario: load_skill -> run_script -> write_memory -> run_subagent -> final answer
    const isSubagentTurn = systemMsg.includes("# Fact Checker Subagent");
    if (isSubagentTurn) {
      return {
        content: "Fact check complete: verified word count and release note structure.",
        toolCalls: [],
        metrics: {
          loadDurationNs: 800_000,
          promptEvalCount,
          evalCount: 20,
          doneReason: "stop",
        },
      };
    }

    if (lower.includes("release notes") || lower.includes("[full-l4]")) {
      if (
        toolMessages.length === 0 &&
        hasTool("load_skill") &&
        systemMsg.includes("release-notes")
      ) {
        return {
          content: "",
          toolCalls: [{ function: { name: "load_skill", arguments: { name: "release-notes" } } }],
          metrics: {
            loadDurationNs: 1_000_000,
            promptEvalCount,
            evalCount: 18,
            doneReason: "tool_calls",
          },
        };
      }
      if (
        toolMessages.length <= 1 &&
        hasTool("run_script") &&
        systemMsg.includes("word_stats.py")
      ) {
        return {
          content: "",
          toolCalls: [
            {
              function: {
                name: "run_script",
                arguments: { name: "word_stats.py", stdin: lastUser },
              },
            },
          ],
          metrics: {
            loadDurationNs: 1_000_000,
            promptEvalCount,
            evalCount: 22,
            doneReason: "tool_calls",
          },
        };
      }
      if (
        toolMessages.length <= 2 &&
        hasTool("write_memory") &&
        systemMsg.includes("LongTermMEMORY")
      ) {
        return {
          content: "",
          toolCalls: [
            {
              function: {
                name: "write_memory",
                arguments: { mode: "append", content: "User requested release notes summary." },
              },
            },
          ],
          metrics: {
            loadDurationNs: 1_000_000,
            promptEvalCount,
            evalCount: 20,
            doneReason: "tool_calls",
          },
        };
      }
      if (
        toolMessages.length <= 3 &&
        hasTool("run_subagent") &&
        systemMsg.includes("fact_checker")
      ) {
        return {
          content: "",
          toolCalls: [
            {
              function: {
                name: "run_subagent",
                arguments: { name: "fact_checker", task: "Verify release note summary." },
              },
            },
          ],
          metrics: {
            loadDurationNs: 1_000_000,
            promptEvalCount,
            evalCount: 24,
            doneReason: "tool_calls",
          },
        };
      }
    }

    // Memory-only starter prompt
    if (lower.includes("remember") && toolMessages.length === 0 && hasTool("write_memory")) {
      return {
        content: "",
        toolCalls: [
          {
            function: {
              name: "write_memory",
              arguments: { mode: "append", content: lastUser },
            },
          },
        ],
        metrics: {
          loadDurationNs: 1_000_000,
          promptEvalCount,
          evalCount: 18,
          doneReason: "tool_calls",
        },
      };
    }

    const activeGuardrails = systemMsg.includes("[c2:guardrails]");
    const content = [
      `**Stub response** to \`${lastUser.replace(/\s+/g, " ").slice(0, 60)}\``,
      "",
      `- **guardrails:** \`${activeGuardrails ? "on" : "off"}\``,
      `- **tools_used:** \`${toolMessages.length}\``,
    ].join("\n");
    return {
      content,
      toolCalls: [],
      metrics: {
        loadDurationNs: 1_000_000,
        promptEvalCount,
        evalCount: 32,
        doneReason: "stop",
      },
    };
  }
}
