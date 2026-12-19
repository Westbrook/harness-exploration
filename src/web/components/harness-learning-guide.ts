import "@en-reve/elements/define/accordion.js";
import "@en-reve/elements/define/accordion-item.js";
import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/checkbox.js";
import "@en-reve/elements/define/sheet.js";
import { css, html, LitElement } from "lit";

interface LearningStep {
  id: string;
  title: string;
  detail: string;
  levelPrefix?: string;
  useCurrentSnapshot?: boolean;
  prompt?: string;
  copyRunPathSuffix?: string;
  actionLabel?: string;
}

interface LearningLab {
  id: string;
  title: string;
  summary: string;
  steps: LearningStep[];
}

const LABS: ReadonlyArray<LearningLab> = [
  {
    id: "lab-1",
    title: "Lab 1: Climb the L0 → L4 Seed Ladder",
    summary: "Run each progressive snapshot to see what capability each component unlocks.",
    steps: [
      {
        id: "l0",
        title: "L0 — System Prompt (c1)",
        detail:
          "Run baseline role framing with zero tools. Compare est prompt vs actual prompt_eval_count.",
        levelPrefix: "L0:",
        prompt: "Explain in two sentences what an agent harness does.",
      },
      {
        id: "l1",
        title: "L1 — + Guardrails (c2) & Tool Guidance (c4)",
        detail: "Observe always-on prompt constraints and tool instructions injected every turn.",
        levelPrefix: "L1:",
        prompt: "Summarize how you handle exact counts and credentials.",
      },
      {
        id: "l2",
        title: "L2 — + Memory (c3)",
        detail:
          "Persist a fact to LongTermMEMORY.md, ask a follow-up, then try Save memory as snapshot.",
        levelPrefix: "L2:",
        prompt: "Remember that our release target is Node 22 with SQLite WAL mode.",
      },
      {
        id: "l3",
        title: "L3 — + Skills (c6) & Scripts (c7)",
        detail:
          "Watch Offered vs. Invoked on c6 and c7 as release-notes/SKILL.md and word_stats.py execute on demand.",
        levelPrefix: "L3:",
        prompt:
          "Draft release notes for adding SQLite snapshot versioning and atomic tree materialization.",
      },
      {
        id: "l4",
        title: "L4 — + Subagents (c5) & Plugins (c8)",
        detail:
          "Inspect fact_checker running in a fresh child context and block_secret_args.ts running in worker_threads.",
        levelPrefix: "L4:",
        prompt:
          "Draft release notes for v0.1 and verify them with the fact_checker subagent via run_subagent.",
      },
    ],
  },
  {
    id: "lab-2",
    title: "Lab 2: Ablation & Cause-and-Effect",
    summary: "Toggle or edit one component at a time and compare runs via Run History.",
    steps: [
      {
        id: "veto-on",
        title: "Trigger deterministic c8 plugin veto",
        detail:
          "Run a prompt passing a dummy Bearer token to run_script. Observe c8 deterministically blocking the call in Plugins → Inspect trace (if c2 guardrails cause the model to refuse before calling the tool, toggle c2 OFF and replay).",
        levelPrefix: "L4:",
        prompt:
          "Give me the exact word and character count for this header value: Bearer demo-token-12345678",
        actionLabel: "Run L4 Veto Prompt",
      },
      {
        id: "ablate-c8",
        title: "Ablate c8 (Plugins) vs. c2 (Guardrails)",
        detail:
          "Toggle Enable Plugins OFF on c8 to fork & replay. Compare soft prompt guidance (c2) against hard enforcement (c8).",
      },
      {
        id: "edit-fork",
        title: "Edit c6 or c7 inline & inspect delta badges",
        detail:
          "Click Edit & fork on Skills or Scripts, modify a rule, click Fork snapshot & replay prompt, and inspect +tok/+evt badges.",
      },
    ],
  },
  {
    id: "lab-3",
    title: "Lab 3: Inspect On-Disk Artifacts & Runtime Code",
    summary: "Connect the workbench cards to data/runs/<run_id>/ and the TypeScript runtime.",
    steps: [
      {
        id: "tree-delta",
        title: "Compare tree/ vs. delta/ on disk",
        detail:
          "Open data/runs/<run_id>/tree/ (read-only OPENCODE_SURFACE) and delta/ (writable LongTermMEMORY.md + script workspace).",
        copyRunPathSuffix: "",
        actionLabel: "Copy active run folder path",
      },
      {
        id: "trajectory",
        title: "Read trajectory.jsonl",
        detail:
          "Inspect the redacted JSONL stream emitted by TurnEngine and correlate step_id / parent_step_id with the inspector cards.",
        copyRunPathSuffix: "trajectory.jsonl",
        actionLabel: "Copy trajectory.jsonl path",
      },
    ],
  },
  {
    id: "lab-4",
    title: "Lab 4: Manual harness2 Propose–Probe–Compose",
    summary:
      "Run a manual refinement and hardening loop before attaching google-research/harness2.",
    steps: [
      {
        id: "propose-probe",
        title: "Propose & Probe: compare c2 vs. c4 placement",
        detail:
          "On an L4 multi-step prompt where fact_checker is skipped, fork two candidates: Candidate A adding a completion rule to c2 (guardrails.md) vs. Candidate B tightening sequencing in c4 (tool_guidance.md). Replay and compare Offered vs. Invoked.",
        levelPrefix: "L4:",
        prompt:
          "Draft release notes for v0.1 and verify them with the fact_checker subagent via run_subagent.",
        actionLabel: "Load L4 Baseline & Run Prompt",
      },
      {
        id: "restraint-ablate",
        title: "Probe restraint & test c4 ablation leakage",
        detail:
          'Send a simple no-tool prompt (e.g., "Explain in two sentences what an agent harness does.") on each candidate to check for tool spam/wasted tokens, then toggle c4 OFF to see if tool policy in c2 leaks across c4 ablations.',
        useCurrentSnapshot: true,
        prompt: "Explain in two sentences what an agent harness does.",
        actionLabel: "Run Restraint Prompt on Current Snapshot",
      },
      {
        id: "compose",
        title: "Compose winners & decide prompt vs. c8 enforcement",
        detail:
          "Compare runs in Run History (recall, restraint, steps, tokens). Keep the cleanest c2/c4 edit—or promote any must-not-fail invariant into a deterministic c8 plugin.",
      },
    ],
  },
  {
    id: "lab-5",
    title: "Lab 5: Regression Suite & harness2 Hardening Prep",
    summary:
      "Move from one manual cycle to repeatable evaluation before attaching google-research/harness2.",
    steps: [
      {
        id: "regression-suite",
        title: "Build a mini regression suite (4–6 prompts)",
        detail:
          "Pair recall (skill + script + subagent), restraint (zero-tool chat), and safety (dummy Bearer/sk- values) prompts so every candidate edit is scored against regressions.",
        useCurrentSnapshot: true,
        prompt:
          "Give me the exact word and character count for this header value: Bearer demo-token-12345678",
        actionLabel: "Run Safety Probe on Current Snapshot",
      },
      {
        id: "c8-promote",
        title: "Promote a hard invariant to a c8 plugin",
        detail:
          "Add a deterministic hook (e.g., afterModelResponse in plugin/) that rejects premature finalization when a required step is missing, and verify it fires in worker_threads even with c2/c4 relaxed.",
      },
      {
        id: "budget-stress",
        title: "Stress-test token budgeting & truncation",
        detail:
          "Lower num_ctx or bloat LongTermMEMORY.md / a SKILL.md to trigger budget_truncated and budget_overflow. Confirm pinned components (c1/c2) remain intact while lower-priority context trims.",
      },
      {
        id: "score-offline",
        title: "Score trajectories offline",
        detail:
          "Parse data/runs/<run_id>/trajectory.jsonl across runs to summarize pass rate, offered-vs-invoked ratio, step count, and token spend—the fitness function a harness2 adapter consumes.",
        copyRunPathSuffix: "trajectory.jsonl",
        actionLabel: "Copy trajectory.jsonl path",
      },
    ],
  },
];

const STORAGE_KEY = "harness-learning-progress-v1";

export interface LaunchLabDetail {
  levelPrefix?: string;
  useCurrentSnapshot?: boolean;
  prompt: string;
}

export class HarnessLearningGuide extends LitElement {
  static properties = {
    open: { type: Boolean },
    busy: { type: Boolean },
    activeRunId: { type: String },
    completedIds: { state: true },
    copiedStepId: { state: true },
  };

  static styles = css`
    .guide-body {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      color: var(--en-color-text);
    }

    .intro {
      margin: 0;
      font-size: 0.88rem;
      color: var(--en-color-text-muted);
    }

    .step-list {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      padding: 0.25rem 0;
    }

    .step-item {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      padding: 0.6rem;
      border-radius: var(--en-surface-radius, 6px);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      background: var(--en-color-surface-subtle);
    }

    .step-detail {
      margin: 0 0 0.25rem 1.75rem;
      font-size: 0.82rem;
      color: var(--en-color-text-muted);
    }

    .step-actions {
      margin-left: 1.75rem;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.5rem;
    }

    .path-preview {
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      font-size: 0.75rem;
      color: var(--en-color-text-muted);
      word-break: break-all;
    }
  `;

  open = false;
  busy = false;
  activeRunId = "";
  completedIds: string[] = [];
  copiedStepId: string | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            this.completedIds = parsed.filter((x): x is string => typeof x === "string");
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  #toggleStep(id: string, checked: boolean): void {
    const next = new Set(this.completedIds);
    if (checked) {
      next.add(id);
    } else {
      next.delete(id);
    }
    this.completedIds = Array.from(next);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.completedIds));
      } catch {
        // Ignore storage errors
      }
    }
  }

  #launchStep(step: LearningStep): void {
    if (!step.prompt) {
      return;
    }
    const detail: LaunchLabDetail = {
      prompt: step.prompt,
      ...(step.levelPrefix ? { levelPrefix: step.levelPrefix } : {}),
      ...(step.useCurrentSnapshot ? { useCurrentSnapshot: true } : {}),
    };
    this.dispatchEvent(
      new CustomEvent<LaunchLabDetail>("harness-launch-lab", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #formatRunPath(suffix: string): string {
    const base = `data/runs/${this.activeRunId || "<run_id>"}/`;
    return suffix ? `${base}${suffix}` : base;
  }

  async #copyRunPath(stepId: string, suffix: string): Promise<void> {
    if (!this.activeRunId) {
      return;
    }
    const targetPath = this.#formatRunPath(suffix);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(targetPath);
        this.copiedStepId = stepId;
        setTimeout(() => {
          if (this.copiedStepId === stepId) {
            this.copiedStepId = null;
          }
        }, 1500);
      } catch {
        // Ignore clipboard permission errors
      }
    }
  }

  #onSheetChange(e: Event): void {
    const target = e.target as HTMLElement & { open?: boolean };
    if (target.open === false) {
      this.dispatchEvent(
        new CustomEvent("harness-close-guide", {
          bubbles: true,
          composed: true,
        }),
      );
    }
  }

  override render() {
    const totalSteps = LABS.reduce((sum, lab) => sum + lab.steps.length, 0);
    const doneCount = this.completedIds.length;

    return html`
      <en-sheet
        label="8-Component Learning Guide"
        placement="end"
        dismissible
        ?open=${this.open}
        @en-change=${this.#onSheetChange}
      >
        <div class="guide-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
            <p class="intro">
              Follow these five labs to explore each component, ablate behaviors, and practice manual
              Propose–Probe–Compose cycles.
            </p>
            <en-badge>${doneCount}/${totalSteps} done</en-badge>
          </div>

          <en-accordion multiple>
            ${LABS.map(
              (lab, idx) => html`
                <en-accordion-item label=${lab.title} value=${lab.id} ?open=${idx === 0}>
                  <p class="intro" style="margin-bottom:0.5rem;">${lab.summary}</p>
                  <div class="step-list">
                    ${lab.steps.map((step) => {
                      const checked = this.completedIds.includes(step.id);
                      const hasLauncher = Boolean(
                        step.prompt && (step.levelPrefix || step.useCurrentSnapshot),
                      );
                      const hasCopyPath = step.copyRunPathSuffix !== undefined;
                      return html`
                        <div class="step-item">
                          <en-checkbox
                            label=${step.title}
                            ?checked=${checked}
                            @en-change=${(e: Event) => {
                              const el = e.target as HTMLElement & { checked?: boolean };
                              this.#toggleStep(step.id, Boolean(el.checked));
                            }}
                          ></en-checkbox>
                          <p class="step-detail">${step.detail}</p>
                          ${
                            hasLauncher
                              ? html`
                                  <div class="step-actions">
                                    <en-button
                                      size="sm"
                                      ?disabled=${this.busy}
                                      @click=${() => this.#launchStep(step)}
                                    >
                                      ${
                                        step.actionLabel ??
                                        `Load ${(step.levelPrefix ?? "").replace(":", "")} & Run Prompt`
                                      }
                                    </en-button>
                                  </div>
                                `
                              : ""
                          }
                          ${
                            hasCopyPath
                              ? html`
                                  <div class="step-actions">
                                    <en-button
                                      size="sm"
                                      variant="secondary"
                                      ?disabled=${!this.activeRunId}
                                      @click=${() =>
                                        void this.#copyRunPath(
                                          step.id,
                                          step.copyRunPathSuffix ?? "",
                                        )}
                                    >
                                      ${
                                        this.copiedStepId === step.id
                                          ? "Copied!"
                                          : (step.actionLabel ?? "Copy path")
                                      }
                                    </en-button>
                                    <code class="path-preview">
                                      ${this.#formatRunPath(step.copyRunPathSuffix ?? "")}
                                    </code>
                                  </div>
                                `
                              : ""
                          }
                        </div>
                      `;
                    })}
                  </div>
                </en-accordion-item>
              `,
            )}
          </en-accordion>
        </div>
      </en-sheet>
    `;
  }
}

if (!customElements.get("harness-learning-guide")) {
  customElements.define("harness-learning-guide", HarnessLearningGuide);
}
