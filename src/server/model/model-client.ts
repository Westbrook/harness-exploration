import { Ollama } from "ollama";
import type { OllamaMetrics } from "../../shared/types.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: ModelToolCall[];
}

export interface ModelToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      required?: string[];
      properties: Record<
        string,
        { type: string; description: string; enum?: string[]; items?: { type: string } }
      >;
    };
  };
}

export interface ModelToolCall {
  function: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

export interface ModelChatRequest {
  model: string;
  messages: ChatMessage[];
  tools: ModelToolDefinition[];
  numCtx: number;
  signal?: AbortSignal;
}

export interface ModelChatResponse {
  content: string;
  toolCalls: ModelToolCall[];
  metrics: OllamaMetrics;
}

export interface ModelPreflightResult {
  ok: boolean;
  reason?: string;
}

export interface ModelClient {
  chat(request: ModelChatRequest): Promise<ModelChatResponse>;
  preflight(modelTag: string): Promise<ModelPreflightResult>;
}

export class OllamaModelClient implements ModelClient {
  readonly #client: Ollama;

  constructor(baseUrl: string) {
    this.#client = new Ollama({ host: baseUrl });
  }

  async chat(request: ModelChatRequest): Promise<ModelChatResponse> {
    if (request.signal?.aborted) {
      throw new Error("Turn aborted before Ollama request");
    }

    const abortPromise = request.signal
      ? new Promise<never>((_, reject) => {
          request.signal?.addEventListener(
            "abort",
            () => {
              this.#client.abort();
              reject(new Error("Turn aborted"));
            },
            { once: true },
          );
        })
      : null;

    const chatPromise = this.#client.chat({
      model: request.model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
      })),
      tools: request.tools.length > 0 ? request.tools : undefined,
      stream: false,
      options: {
        num_ctx: request.numCtx,
      },
    });

    const response = abortPromise
      ? await Promise.race([chatPromise, abortPromise])
      : await chatPromise;

    const toolCalls: ModelToolCall[] = (response.message.tool_calls ?? []).map((tc) => ({
      function: {
        name: tc.function.name,
        arguments:
          tc.function.arguments && typeof tc.function.arguments === "object"
            ? (tc.function.arguments as Record<string, unknown>)
            : {},
      },
    }));

    return {
      content: response.message.content ?? "",
      toolCalls,
      metrics: {
        loadDurationNs: response.load_duration ?? 0,
        promptEvalCount: response.prompt_eval_count ?? 0,
        evalCount: response.eval_count ?? 0,
        doneReason: response.done_reason ?? "stop",
      },
    };
  }

  async preflight(modelTag: string): Promise<ModelPreflightResult> {
    try {
      const list = await this.#client.list();
      const found = list.models.some((m) => m.name === modelTag || m.model === modelTag);
      if (!found) {
        return {
          ok: false,
          reason: `Ollama is reachable, but model "${modelTag}" is not installed.`,
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        reason: `Ollama unreachable: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}
