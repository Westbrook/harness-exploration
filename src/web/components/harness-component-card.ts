import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/card.js";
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
    expanded: { state: true },
    editing: { state: true },
    selectedFilePath: { state: true },
    draftContent: { state: true },
  };

  static styles = css`
    :host {
      display: block;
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
      gap: 0.5rem;
      min-width: 0;
    }

    .title {
      font-weight: 600;
      font-size: 0.95rem;
      margin: 0;
    }

    .role-summary {
      margin: 0.25rem 0 0.5rem;
      font-size: 0.84rem;
      color: var(--en-color-text-muted, #4b5563);
    }

    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      align-items: center;
      margin-bottom: 0.5rem;
      font-size: 0.8rem;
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
      border-radius: 6px;
      border: 1px solid var(--en-color-border-subtle, #d1d5db);
      background: var(--en-color-surface-subtle, #f9fafb);
    }

    .step-item {
      padding: 0.45rem 0;
      border-bottom: 1px solid var(--en-color-border-subtle, #e5e7eb);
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
    }

    pre {
      margin: 0.35rem 0 0;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 0.78rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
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

    select,
    textarea.native-editor {
      font: inherit;
      padding: 0.4rem 0.5rem;
      border-radius: 4px;
      border: 1px solid var(--en-color-border-default, #9ca3af);
      background: var(--en-color-surface-default, #ffffff);
      color: var(--en-color-text-default, #111827);
    }

    textarea.native-editor {
      width: 100%;
      box-sizing: border-box;
      min-height: 7rem;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.8rem;
    }

    .offered-list {
      font-size: 0.78rem;
      margin: 0.25rem 0;
    }
  `;

  componentKey: ComponentKey = "system_prompt";
  attribution: ComponentAttribution | null = null;
  snapshot: SnapshotWithFiles | null = null;
  canReplay = false;
  busy = false;
  expanded = false;
  editing = false;
  selectedFilePath = "";
  draftContent = "";

  #getFiles(): Array<{ relPath: string; content: string }> {
    return this.snapshot?.files[this.componentKey] ?? [];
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
    const select = e.target as HTMLSelectElement;
    this.selectedFilePath = select.value;
    const match = this.#getFiles().find((f) => f.relPath === select.value);
    this.draftContent = match ? match.content : "";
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
      <en-card data-component-card=${this.componentKey}>
        <div slot="header" class="header-row">
          <div class="title-group">
            <en-badge>${meta.slot}</en-badge>
            <h3 class="title">${meta.label}</h3>
            <en-badge data-status=${status}>${status}</en-badge>
            ${attr?.truncated ? html`<en-badge>truncated</en-badge>` : nothing}
            ${attr?.deltaSummary ? html`<en-badge>${attr.deltaSummary}</en-badge>` : nothing}
          </div>
          <en-switch
            label=${`Enable ${meta.label}`}
            ?checked=${enabled}
            ?disabled=${this.busy}
            @en-change=${this.#onToggleAblation}
          ></en-switch>
        </div>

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
            ?disabled=${this.busy}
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
                    <label for=${`file-select-${this.componentKey}`}>File:</label>
                    ${
                      files.length > 1
                        ? html`
                            <select
                              id=${`file-select-${this.componentKey}`}
                              .value=${this.selectedFilePath}
                              @change=${this.#onFileSelect}
                            >
                              ${files.map(
                                (f) => html`<option value=${f.relPath}>${f.relPath}</option>`,
                              )}
                            </select>
                          `
                        : html`<code>${this.selectedFilePath}</code>`
                    }
                  </div>
                  <textarea
                    class="native-editor"
                    aria-label=${`${meta.label} content`}
                    .value=${this.draftContent}
                    @input=${(e: Event) => {
                      this.draftContent = (e.target as HTMLTextAreaElement).value;
                    }}
                  ></textarea>
                  <div class="actions">
                    <en-button size="sm" @click=${() => this.#emitFork(true)}>
                      ${this.canReplay ? "Fork snapshot & replay prompt" : "Fork snapshot"}
                    </en-button>
                    <en-button size="sm" @click=${() => this.#emitFork(false)}>
                      Save fork only
                    </en-button>
                  </div>
                </div>
              `
            : nothing
        }
      </en-card>
    `;
  }
}

if (!customElements.get("harness-component-card")) {
  customElements.define("harness-component-card", HarnessComponentCard);
}
