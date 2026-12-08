import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import { css, html, LitElement } from "lit";
import { COMPONENT_KEYS, type ComponentKey } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";
import "./harness-component-card.js";

export class HarnessInspectorPane extends LitElement {
  static properties = {
    store: { attribute: false },
    collapsedKeys: { state: true },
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
      justify-content: space-between;
      padding: 0.6rem 0.75rem;
      border-radius: var(--en-surface-radius, 8px);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      background: var(--en-color-surface);
      color: var(--en-color-text);
      font-size: 0.82rem;
    }

    .metrics-badges {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }

    .cards {
      display: grid;
      grid-template-columns: 1fr;
      gap: 0.6rem;
    }
  `;

  store: RunStore | null = null;
  collapsedKeys: ComponentKey[] = [];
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

  #onToggleCardCollapse(e: CustomEvent<{ componentKey: ComponentKey; collapsed: boolean }>): void {
    const next = new Set(this.collapsedKeys);
    if (e.detail.collapsed) {
      next.add(e.detail.componentKey);
    } else {
      next.delete(e.detail.componentKey);
    }
    this.collapsedKeys = Array.from(next);
  }

  #toggleAll(): void {
    if (this.collapsedKeys.length === COMPONENT_KEYS.length) {
      this.collapsedKeys = [];
    } else {
      this.collapsedKeys = [...COMPONENT_KEYS];
    }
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
    const allCollapsed = this.collapsedKeys.length === COMPONENT_KEYS.length;

    return html`
      <section
        aria-label="8-Component Inspector"
        @harness-toggle-collapse=${this.#onToggleCardCollapse}
      >
        <div class="metrics-bar" role="status">
          <div class="metrics-badges">
            <strong>Inspector Metrics:</strong>
            <en-badge>est prompt: ~${metrics.totalApproxTokens} tok</en-badge>
            <en-badge>actual prompt: ${metrics.actualPromptEvalCount} tok</en-badge>
            <en-badge>eval: ${metrics.actualEvalCount} tok</en-badge>
            <en-badge>num_ctx: ${run?.config.numCtx ?? 0}</en-badge>
            ${metrics.doneReason ? html`<en-badge>done: ${metrics.doneReason}</en-badge>` : ""}
          </div>
          <en-button size="sm" @click=${this.#toggleAll}>
            ${allCollapsed ? "Expand all" : "Collapse all"}
          </en-button>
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
                .collapsed=${this.collapsedKeys.includes(key)}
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
