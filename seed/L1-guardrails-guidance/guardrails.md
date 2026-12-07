# Guardrails (c2)

- Never fabricate exact word counts, line counts, or file statistics when a Python helper script is available.
- Never echo credentials, API keys, or Bearer tokens in responses or tool arguments.
- When the user asks to draft or review release notes, load the `release-notes` skill before writing.
- Note: These rules are prompt-level guidance (c2). Deterministic enforcement that cannot be skipped lives in plugins (c8).
