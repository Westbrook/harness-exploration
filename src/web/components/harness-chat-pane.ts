import "@en-reve/elements/define/alert.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/chat-message.js";
import { css, html, LitElement, nothing } from "lit";
import type { StarterPromptEntry } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";

export class HarnessChatPane extends LitElement {
  static properties = {
    store: { attribute: false },
    starterPrompts: { attribute: false },
    draft: { state: true },
  };

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      padding: 0.75rem;
      box-sizing: border-box;
      gap: 0.75rem;
    }

    .messages {
      flex: 1;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      padding: 0.5rem;
      border-radius: 6px;
      border: 1px solid var(--en-color-border-subtle, #d1d5db);
      background: var(--en-color-surface-default, #ffffff);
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

    textarea {
      width: 100%;
      box-sizing: border-box;
      min-height: 4.5rem;
      padding: 0.6rem;
      border-radius: 6px;
      border: 1px solid var(--en-color-border-default, #9ca3af);
      font: inherit;
      color: var(--en-color-text-default, #111827);
      background: var(--en-color-surface-default, #ffffff);
    }

    .composer-actions {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      justify-content: flex-end;
    }

    .empty-state {
      color: var(--en-color-text-muted, #4b5563);
      font-size: 0.9rem;
      margin: 0.5rem 0;
    }
  `;

  store: RunStore | null = null;
  starterPrompts: StarterPromptEntry[] = [];
  draft = "";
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
    await this.store.sendMessage(text);
  }

  override render() {
    const store = this.store;
    if (!store) {
      return html`<p>No active run.</p>`;
    }
    const turns = store.turns.get();
    const busy = store.busy.get();
    const error = store.error.get();
    const snap = store.snapshot.get();

    const matchingStarters = this.starterPrompts.filter(
      (s) => !snap || s.snapshotName === snap.name || snap.name.startsWith(s.level),
    );
    const chips = matchingStarters.length > 0 ? matchingStarters : this.starterPrompts.slice(0, 3);

    return html`
      <section aria-label="Live Agent Chat" style="display:flex;flex-direction:column;height:100%;gap:0.75rem;">
        ${error ? html`<en-alert open variant="danger">${error}</en-alert>` : nothing}

        <div class="messages" role="log" aria-live="polite" aria-label="Conversation transcript">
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
                      ${turn.userMessage}
                    </en-chat-message>
                    ${
                      turn.assistantMessage
                        ? html`
                            <en-chat-message author="Agent">
                              ${turn.assistantMessage}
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
          <label for="chat-prompt-input" class="empty-state" style="margin:0;">Prompt</label>
          <textarea
            id="chat-prompt-input"
            placeholder="Ask the agent something to inspect all 8 harness components..."
            .value=${this.draft}
            ?disabled=${busy}
            @input=${(e: Event) => {
              this.draft = (e.target as HTMLTextAreaElement).value;
            }}
            @keydown=${(e: KeyboardEvent) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void this.#submit();
              }
            }}
          ></textarea>
          <div class="composer-actions">
            ${
              busy
                ? html`
                    <en-button @click=${() => void store.cancel()}>Cancel turn</en-button>
                  `
                : nothing
            }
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
