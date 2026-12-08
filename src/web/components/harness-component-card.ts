import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/card.js";
import "@en-reve/elements/define/select.js";
import "@en-reve/elements/define/select-option.js";
import "@en-reve/elements/define/switch.js";
import "@en-reve/elements/define/textarea.js";
import { css, html, LitElement, nothing } from "lit";
import {
  COMPONENT_METADATA,
  type ComponentKey,
  type SnapshotWithFiles,
} from "../../shared/types.js";
import type { ComponentAttribution } from "../state/run-store.js";

export interface ForkComponentDetail {
  component: ComponentKey;
  relPath: string;
  content: string | null;
  disabled?: boolean;
  replayPrompt: boolean;
}

export class HarnessComponentCard extends LitElement {
  static properties = {
    componentKey: { type: String },
    attribution: { attribute: false },
    snapshot: { attribute: false },
    canReplay: { type: Boolean },
    busy: { type: Boolean },
    collapsed: { type: Boolean },
    expanded: { state: true },
    editing: { state: true },
    selectedFilePath: { state: true },
    draftContent: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      color: var(--en-color-text);
    }

    en-card {
      width: 100%;
    }

    .header-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .title-group {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      min-width: 0;
      flex-wrap: wrap;
    }

    .header-controls {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .compact-stats {
      font-size: 0.78rem;
      color: var(--en-color-text-muted);
    }

    .caret {
      display: block;
      transition: transform 150ms ease;
    }

    .caret.collapsed {
      transform: rotate(-90deg);
    }

    @media (prefers-reduced-motion: reduce) {
      .caret {
        transition: none;
      }
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    en-switch::part(label-text) {
      display: none;
    }

    .title {
      font-weight: 600;
      font-size: 0.95rem;
      margin: 0;
      color: var(--en-color-text);
    }

    .role-summary {
      margin: 0.25rem 0 0.5rem;
      font-size: 0.84rem;
      color: var(--en-color-text-muted);
    }

    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      margin-bottom: 0.5rem;
      font-size: 0.8rem;
      color: var(--en-color-text);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      margin-top: 0.5rem;
    }

    .trace-box,
    .editor-box {
      margin-top: 0.65rem;
      padding: 0.65rem;
      border-radius: var(--en-surface-radius, 6px);
      border: 1px solid var(--en-surface-border-color);
      background: var(--en-color-surface-subtle);
      color: var(--en-color-text);
    }

    .step-item {
      padding: 0.45rem 0;
      border-bottom: 1px solid var(--en-surface-border-color);
    }

    .step-item:last-child {
      border-bottom: none;
    }

    .step-header {
      font-size: 0.78rem;
      font-weight: 600;
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      color: var(--en-color-text);
    }

    pre {
      margin: 0.35rem 0 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 0.78rem;
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      color: var(--en-color-text);
      max-height: 12rem;
      overflow: auto;
    }

    .file-row {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      margin-bottom: 0.5rem;
      flex-wrap: wrap;
    }

    code {
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      font-size: 0.82rem;
      color: var(--en-color-text);
    }

    en-textarea {
      width: 100%;
    }

    .offered-list {
      font-size: 0.78rem;
      margin: 0.25rem 0;
      color: var(--en-color-text);
    }
  `;

  componentKey: ComponentKey = "system_prompt";
  attribution: ComponentAttribution | null = null;
  snapshot: SnapshotWithFiles | null = null;
  canReplay = false;
  busy = false;
  collapsed = false;
  expanded = false;
  editing = false;
  selectedFilePath = "";
  draftContent = "";

  #getFiles(): Array<{ relPath: string; content: string }> {
    return this.snapshot?.files[this.componentKey] ?? [];
  }

  #toggleCollapse(): void {
    const next = !this.collapsed;
    this.collapsed = next;
    this.dispatchEvent(
      new CustomEvent<{ componentKey: ComponentKey; collapsed: boolean }>(
        "harness-toggle-collapse",
        {
          detail: { componentKey: this.componentKey, collapsed: next },
          bubbles: true,
          composed: true,
        },
      ),
    );
  }

  #openEditor(): void {
    const meta = COMPONENT_METADATA[this.componentKey];
    const files = this.#getFiles();
    const first = files[0];
    this.selectedFilePath = first ? first.relPath : meta.surfacePath.replace("<name>", "custom");
    this.draftContent = first ? first.content : "";
    this.editing = !this.editing;
  }

  #onFileSelect(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    const nextPath = target.value ?? "";
    if (!nextPath) {
      return;
    }
    this.selectedFilePath = nextPath;
    const match = this.#getFiles().find((f) => f.relPath === nextPath);
    this.draftContent = match ? match.content : "";
  }

  #onDraftInput(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    this.draftContent = target.value ?? "";
  }

  #onToggleAblation(e: Event): void {
    const target = e.target as HTMLElement & { checked?: boolean };
    const enabled = Boolean(target.checked);
    const detail: ForkComponentDetail = {
      component: this.componentKey,
      relPath: "",
      content: null,
      disabled: !enabled,
      replayPrompt: this.canReplay,
    };
    this.dispatchEvent(
      new CustomEvent<ForkComponentDetail>("harness-fork-component", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #emitFork(replayPrompt: boolean): void {
    const detail: ForkComponentDetail = {
      component: this.componentKey,
      relPath: this.selectedFilePath,
      content: this.draftContent,
      replayPrompt,
    };
    this.editing = false;
    this.dispatchEvent(
      new CustomEvent<ForkComponentDetail>("harness-fork-component", {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  #emitSaveMemory(): void {
    this.dispatchEvent(
      new CustomEvent("harness-save-memory", {
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const meta = COMPONENT_METADATA[this.componentKey];
    const attr = this.attribution;
    const status = attr?.status ?? "idle";
    const enabled = status !== "disabled";
    const files = this.#getFiles();

    return html`
      <en-card data-component-card=${this.componentKey} data-collapsed=${String(this.collapsed)}>
        <div slot="header" class="header-row">
          <div class="title-group">
            <en-button
              icon-only
              variant="ghost"
              size="sm"
              aria-expanded=${String(!this.collapsed)}
              @click=${this.#toggleCollapse}
            >
              <svg
                class=${this.collapsed ? "caret collapsed" : "caret"}
                width="14"
                height="14"
                viewBox="0 0 16 16"
                aria-hidden="true"
              >
                <path
                  d="M4.5 6l3.5 4 3.5-4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span class="sr-only">
                ${this.collapsed ? `Expand ${meta.label}` : `Collapse ${meta.label}`}
              </span>
            </en-button>
            <en-badge>${meta.slot}</en-badge>
            <h3 class="title">${meta.label}</h3>
            <en-badge data-status=${status}>${status}</en-badge>
            ${
              this.collapsed
                ? html`<span class="compact-stats">~${attr?.approxTokens ?? 0} tok · ${attr?.eventCount ?? 0} evt</span>`
                : nothing
            }
            ${attr?.truncated ? html`<en-badge>truncated</en-badge>` : nothing}
            ${attr?.deltaSummary ? html`<en-badge>${attr.deltaSummary}</en-badge>` : nothing}
          </div>
          <div class="header-controls">
            <en-switch
              label=${`Enable ${meta.label}`}
              ?checked=${enabled}
              ?disabled=${this.busy}
              @en-change=${this.#onToggleAblation}
            ></en-switch>
          </div>
        </div>

        ${
          this.collapsed
            ? nothing
            : html`
                <p class="role-summary">${meta.roleSummary}</p>

                <div class="meta-row">
                  <span><strong>Tokens:</strong> ~${attr?.approxTokens ?? 0}</span>
                  <span><strong>Events:</strong> ${attr?.eventCount ?? 0}</span>
                  <span><strong>Files:</strong> ${files.length}</span>
                </div>

                ${
                  attr && (attr.offered.length > 0 || attr.invoked.length > 0)
                    ? html`
                        <div class="offered-list">
                          <strong>Offered:</strong> ${attr.offered.join(", ") || "none"} |
                          <strong>Invoked:</strong> ${attr.invoked.join(", ") || "none"}
                        </div>
                      `
                    : nothing
                }

                <div class="actions">
                  <en-button
                    size="sm"
                    aria-expanded=${String(this.expanded)}
                    @click=${() => {
                      this.expanded = !this.expanded;
                    }}
                  >
                    ${this.expanded ? "Hide trace" : "Inspect trace"}
                  </en-button>

                  <en-button
                    size="sm"
                    aria-expanded=${String(this.editing)}
                    @click=${this.#openEditor}
                  >
                    ${this.editing ? "Close editor" : "Edit & fork"}
                  </en-button>

                  ${
                    this.componentKey === "memory"
                      ? html`
                          <en-button size="sm" ?disabled=${this.busy} @click=${this.#emitSaveMemory}>
                            Save memory as snapshot
                          </en-button>
                        `
                      : nothing
                  }
                </div>

                ${
                  this.expanded
                    ? html`
                        <div class="trace-box" role="region" aria-label=${`${meta.label} turn trace`}>
                          ${
                            attr && attr.steps.length > 0
                              ? attr.steps.map(
                                  (step) => html`
                                    <div class="step-item">
                                      <div class="step-header">
                                        <span>Step: ${step.stepId}</span>
                                        <span>~${step.approxTokens} tok · ${step.eventTypes.join(", ")}</span>
                                      </div>
                                      <pre>${step.preview}</pre>
                                    </div>
                                  `,
                                )
                              : html`<p class="role-summary">No activity recorded for this component yet.</p>`
                          }
                        </div>
                      `
                    : nothing
                }

                ${
                  this.editing
                    ? html`
                        <div class="editor-box" role="region" aria-label=${`Edit ${meta.label}`}>
                          <div class="file-row">
                            ${
                              files.length > 1
                                ? html`
                                    <en-select
                                      label="File"
                                      size="sm"
                                      .value=${this.selectedFilePath}
                                      @en-change=${this.#onFileSelect}
                                    >
                                      ${files.map(
                                        (f) => html`
                                          <en-select-option value=${f.relPath}>${f.relPath}</en-select-option>
                                        `,
                                      )}
                                    </en-select>
                                  `
                                : html`<span><strong>File:</strong> <code>${this.selectedFilePath}</code></span>`
                            }
                          </div>
                          <en-textarea
                            label=${`${meta.label} content`}
                            rows="6"
                            .value=${this.draftContent}
                            @en-input=${this.#onDraftInput}
                            @en-change=${this.#onDraftInput}
                          ></en-textarea>
                          <div class="actions">
                            <en-button
                              size="sm"
                              variant="primary"
                              ?disabled=${this.busy}
                              @click=${() => this.#emitFork(true)}
                            >
                              ${this.canReplay ? "Fork snapshot & replay prompt" : "Fork snapshot"}
                            </en-button>
                            <en-button
                              size="sm"
                              ?disabled=${this.busy}
                              @click=${() => this.#emitFork(false)}
                            >
                              Save fork only
                            </en-button>
                          </div>
                        </div>
                      `
                    : nothing
                }
              `
        }
      </en-card>
    `;
  }
}

if (!customElements.get("harness-component-card")) {
  customElements.define("harness-component-card", HarnessComponentCard);
}
