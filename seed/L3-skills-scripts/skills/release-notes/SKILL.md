---
name: release-notes
description: Draft structured plain-English release notes with verified word counts.
---

# Release Notes Workflow

1. Run `scripts/word_stats.py` via `run_script` on the input notes to compute exact word and line counts.
2. Group changes under **Added**, **Changed**, and **Fixed** headings.
3. Keep each bullet to one concrete sentence without promotional adjectives.
4. If a `fact_checker` subagent is available, delegate a final verification pass with `run_subagent`.
