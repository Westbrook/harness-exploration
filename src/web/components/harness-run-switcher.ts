import "@en-reve/elements/define/select.js";
import "@en-reve/elements/define/select-option.js";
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
      display: block;
    }

    en-select::part(field) {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 0.5rem;
    }

    en-select::part(label) {
      white-space: nowrap;
      margin: 0;
    }

    en-select::part(focus-frame) {
      margin-block-start: 0;
    }

    en-select::part(focus-frame),
    en-select::part(control) {
      width: 14rem;
      min-width: 14rem;
      max-width: 14rem;
    }
  `;

  runs: RunRecord[] = [];
  activeRunId = "";
  busy = false;

  #onChange(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    const runId = target.value ?? "";
    if (!runId || runId === this.activeRunId) {
      return;
    }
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
      <en-select
        label="Run History"
        size="sm"
        .value=${this.activeRunId}
        ?disabled=${this.busy || this.runs.length === 0}
        @en-change=${this.#onChange}
      >
        ${this.runs.map(
          (r) => html`
            <en-select-option value=${r.runId}>
              ${`${r.runId} (${r.status})${r.parentRunId ? " [fork]" : ""}`}
            </en-select-option>
          `,
        )}
      </en-select>
    `;
  }
}

if (!customElements.get("harness-run-switcher")) {
  customElements.define("harness-run-switcher", HarnessRunSwitcher);
}
