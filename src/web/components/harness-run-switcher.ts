import { css, html, LitElement } from "lit";
import type { RunRecord } from "../../shared/types.js";

export class HarnessRunSwitcher extends LitElement {
  static properties = {
    runs: { attribute: false },
    activeRunId: { type: String },
    busy: { type: Boolean },
  };

  static styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    label {
      font-size: 0.85rem;
      font-weight: 600;
    }

    select {
      font: inherit;
      font-size: 0.85rem;
      padding: 0.35rem 0.5rem;
      border-radius: 5px;
      border: 1px solid var(--en-color-border-default, #9ca3af);
      background: var(--en-color-surface-default, #ffffff);
      color: var(--en-color-text-default, #111827);
      max-width: 16rem;
    }
  `;

  runs: RunRecord[] = [];
  activeRunId = "";
  busy = false;

  #onChange(e: Event): void {
    const runId = (e.target as HTMLSelectElement).value;
    this.dispatchEvent(
      new CustomEvent<{ runId: string }>("harness-select-run", {
        detail: { runId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    return html`
      <label for="run-switcher">Run History</label>
      <select
        id="run-switcher"
        aria-label="Switch historical run"
        .value=${this.activeRunId}
        ?disabled=${this.busy || this.runs.length === 0}
        @change=${this.#onChange}
      >
        ${this.runs.map(
          (r) => html`
            <option value=${r.runId} ?selected=${r.runId === this.activeRunId}>
              ${r.runId} (${r.status})${r.parentRunId ? " [fork]" : ""}
            </option>
          `,
        )}
      </select>
    `;
  }
}

if (!customElements.get("harness-run-switcher")) {
  customElements.define("harness-run-switcher", HarnessRunSwitcher);
}
