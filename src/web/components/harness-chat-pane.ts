import "@en-reve/elements/define/alert.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/chat-message.js";
import "@en-reve/elements/define/textarea.js";
import "@en-reve/elements/define/toolbar.js";
import { css, html, LitElement, nothing } from "lit";
import type { StarterPromptEntry } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";
import "./harness-markdown.js";

export class HarnessChatPane extends LitElement {
  static properties = {
    store: { attribute: false },
    starterPrompts: { attribute: false },
    draft: { state: true },
    previewMode: { state: true },
  };

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      padding: 0.75rem;
      box-sizing: border-box;
      gap: 0.75rem;
      color: var(--en-color-text);
      background: var(--en-color-canvas);
    }

    .pane {
      display: flex;
      flex-direction: column;
      height: 100%;
      gap: 0.75rem;
      min-height: 0;
    }

    .messages {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      padding: 0.75rem;
      border-radius: var(--en-surface-radius, 8px);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      background: var(--en-color-surface);
    }

    .starters {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .composer {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    en-textarea {
      width: 100%;
    }

    .markdown-preview {
      min-height: 4.5rem;
      max-height: 12rem;
      overflow-y: auto;
      padding: 0.65rem 0.75rem;
      border-radius: var(--en-surface-radius, 6px);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      background: var(--en-color-surface);
    }

    .composer-actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
    }

    .empty-state {
      color: var(--en-color-text-muted);
      font-size: 0.9rem;
      margin: 0.5rem 0;
    }

    .alert-actions {
      margin-top: 0.5rem;
      display: flex;
      gap: 0.5rem;
    }
  `;

  store: RunStore | null = null;
  starterPrompts: StarterPromptEntry[] = [];
  draft = "";
  previewMode = false;
  #unsubscribe: (() => void) | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#bindStore();
  }

  override updated(changed: Map<string, unknown>): void {
    if (changed.has("store")) {
      this.#bindStore();
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsubscribe?.();
    this.#unsubscribe = null;
  }

  #bindStore(): void {
    this.#unsubscribe?.();
    this.#unsubscribe = this.store ? this.store.subscribe(() => this.requestUpdate()) : null;
  }

  async #submit(): Promise<void> {
    const text = this.draft.trim();
    if (!text || !this.store) {
      return;
    }
    this.draft = "";
    this.previewMode = false;
    await this.store.sendMessage(text);
  }

  #onPromptInput(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    this.draft = target.value ?? "";
  }

  #emitClearAndRetry(): void {
    this.dispatchEvent(
      new CustomEvent("harness-clear-and-retry", {
        bubbles: true,
        composed: true,
      }),
    );
  }

  #emitForceCancelActive(): void {
    this.dispatchEvent(
      new CustomEvent("harness-force-cancel-active", {
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const store = this.store;
    if (!store) {
      return html`<p class="empty-state">No active run.</p>`;
    }
    const turns = store.turns.get();
    const busy = store.busy.get();
    const error = store.error.get();
    const snap = store.snapshot.get();
    const isActiveRunConflict = Boolean(error?.includes("is currently active"));

    const matchingStarters = this.starterPrompts.filter(
      (s) => !snap || s.snapshotName === snap.name || snap.name.startsWith(s.level),
    );
    const chips = matchingStarters.length > 0 ? matchingStarters : this.starterPrompts.slice(0, 3);

    return html`
      <section class="pane" aria-label="Live Agent Chat">
        ${
          error
            ? html`
                <en-alert open variant="danger">
                  <div>${error}</div>
                  ${
                    isActiveRunConflict
                      ? html`
                          <div class="alert-actions">
                            <en-button size="sm" @click=${this.#emitForceCancelActive}>
                              Force cancel active run
                            </en-button>
                          </div>
                        `
                      : nothing
                  }
                </en-alert>
              `
            : nothing
        }

        <div
          class="messages"
          role="log"
          tabindex="0"
          aria-live="polite"
          aria-label="Conversation transcript"
        >
          ${
            turns.length === 0
              ? html`
                  <p class="empty-state">
                    Send a prompt or pick a starter prompt below to inspect how the active snapshot's
                    8 components shape the turn.
                  </p>
                `
              : turns.map(
                  (turn) => html`
                    <en-chat-message author="You" outgoing>
                      <harness-markdown .content=${turn.userMessage}></harness-markdown>
                    </en-chat-message>
                    ${
                      turn.assistantMessage
                        ? html`
                            <en-chat-message author="Agent">
                              <harness-markdown .content=${turn.assistantMessage}></harness-markdown>
                            </en-chat-message>
                          `
                        : html`
                            <en-chat-message author="Agent">
                              ${turn.status === "running" ? "Running turn..." : `Turn ${turn.status}`}
                            </en-chat-message>
                          `
                    }
                  `,
                )
          }
        </div>

        ${
          chips.length > 0
            ? html`
                <div class="starters" aria-label="Starter prompts">
                  ${chips.map(
                    (chip) => html`
                      <en-button
                        size="sm"
                        ?disabled=${busy}
                        @click=${() => {
                          this.draft = chip.prompt;
                          void this.#submit();
                        }}
                      >
                        ${chip.level}: ${chip.title}
                      </en-button>
                    `,
                  )}
                </div>
              `
            : nothing
        }

        <div class="composer">
          ${
            this.previewMode
              ? html`
                  <div
                    class="markdown-preview"
                    role="region"
                    tabindex="0"
                    aria-label="Markdown prompt preview"
                  >
                    ${
                      this.draft.trim()
                        ? html`<harness-markdown .content=${this.draft}></harness-markdown>`
                        : html`<p class="empty-state" style="margin:0;">Nothing to preview yet.</p>`
                    }
                  </div>
                `
              : html`
                  <en-textarea
                    id="chat-prompt-input"
                    label="Prompt (Markdown supported)"
                    placeholder="Write a prompt using Markdown (headings, lists, code blocks)... Cmd/Ctrl+Enter to send."
                    rows="3"
                    .value=${this.draft}
                    ?disabled=${busy}
                    @en-input=${this.#onPromptInput}
                    @en-change=${this.#onPromptInput}
                    @keydown=${(e: KeyboardEvent) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        void this.#submit();
                      }
                    }}
                  ></en-textarea>
                `
          }

          <div class="composer-actions">
            <en-toolbar label="Run controls">
              <en-button size="sm" @click=${this.#emitClearAndRetry}>
                Clear &amp; Retry
              </en-button>
              <en-button
                size="sm"
                aria-pressed=${String(this.previewMode)}
                @click=${() => {
                  this.previewMode = !this.previewMode;
                }}
              >
                ${this.previewMode ? "Edit Prompt" : "Preview Markdown"}
              </en-button>
              ${
                busy
                  ? html`
                      <en-button size="sm" @click=${() => void store.cancel()}>
                        Cancel turn
                      </en-button>
                    `
                  : nothing
              }
            </en-toolbar>
            <en-button
              variant="primary"
              ?disabled=${busy || this.draft.trim() === ""}
              @click=${() => void this.#submit()}
            >
              Send
            </en-button>
          </div>
        </div>
      </section>
    `;
  }
}

if (!customElements.get("harness-chat-pane")) {
  customElements.define("harness-chat-pane", HarnessChatPane);
}
