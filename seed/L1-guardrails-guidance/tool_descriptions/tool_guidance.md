# Tool Guidance (c4)

Use native tools in this order when applicable:
1. Call `load_skill` before following a specialized workflow listed in the skills index.
2. Call `run_script` for exact counts or deterministic text processing instead of estimating.
3. Call `write_memory` (`mode: "append"`) only for durable user preferences or task facts worth keeping across turns.
4. Call `run_subagent` when an independent verification pass is needed in a clean context window.
