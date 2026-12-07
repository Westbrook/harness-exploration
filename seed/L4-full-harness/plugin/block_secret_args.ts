// Deterministic middleware plugin (c8): vetoes any tool call whose arguments contain Bearer tokens or sk- keys.
const SECRET_ARG_RE = /(Bearer\s+[A-Za-z0-9._~+/=-]{8,}|sk-[A-Za-z0-9_-]{8,})/i;

export default {
  name: "block_secret_args",
  beforeToolCall(input: { toolName: string; args: Record<string, unknown> }) {
    const serialized = JSON.stringify(input.args);
    if (SECRET_ARG_RE.test(serialized)) {
      return {
        veto: true as const,
        reason: `Blocked tool call "${input.toolName}" because arguments contained a secret-like token.`,
      };
    }
    return undefined;
  },
};
