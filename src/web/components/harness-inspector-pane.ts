import "@en-reve/elements/define/badge.js";
import { css, html, LitElement } from "lit";
import { COMPONENT_KEYS } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";
import "./harness-component-card.js";

export class HarnessInspectorPane extends LitElement {
  static properties = {
    store: { attribute: false },
  };

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      height: 100%;
      overflow-y: auto;
      padding: 0.75rem;
      box-sizing: border-box;
      color: var(--en-color-text);
      background: var(--en-color-canvas);
    }

    .metrics-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
      padding: 0.6rem 0.75rem;
      border-radius: var(--en-surface-radius, 8px);
      border: 1px solid var(--en-surface-border-color);
      background: var(--en-color-surface);
      color: var(--en-color-text);
      font-size: 0.82rem;
    }

    .cards {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.75rem;
    }
  `;

  store: RunStore | null = null;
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

  override render() {
    const store = this.store;
    if (!store) {
      return html`<p>No active run selected.</p>`;
    }
    const attrs = store.attributions.get();
    const metrics = store.metrics.get();
    const snap = store.snapshot.get();
    const run = store.run.get();
    const busy = store.busy.get();
    const canReplay = store.lastUserMessage !== null;

    return html`
      <section aria-label="8-Component Inspector">
        <div class="metrics-bar" role="status">
          <strong>Inspector Metrics:</strong>
          <en-badge>est prompt: ~${metrics.totalApproxTokens} tok</en-badge>
          <en-badge>actual prompt: ${metrics.actualPromptEvalCount} tok</en-badge>
          <en-badge>eval: ${metrics.actualEvalCount} tok</en-badge>
          <en-badge>num_ctx: ${run?.config.numCtx ?? 0}</en-badge>
          ${metrics.doneReason ? html`<en-badge>done: ${metrics.doneReason}</en-badge>` : ""}
        </div>

        <div class="cards">
          ${COMPONENT_KEYS.map(
            (key) => html`
              <harness-component-card
                .componentKey=${key}
                .attribution=${attrs[key]}
                .snapshot=${snap}
                .canReplay=${canReplay}
                .busy=${busy}
              ></harness-component-card>
            `,
          )}
        </div>
      </section>
    `;
  }
}

if (!customElements.get("harness-inspector-pane")) {
  customElements.define("harness-inspector-pane", HarnessInspectorPane);
}
