import "@en-reve/elements/define/button.js";
import { css, html, LitElement } from "lit";
import type { SnapshotRecord } from "../../shared/types.js";

export class HarnessSnapshotSelector extends LitElement {
  static properties = {
    snapshots: { attribute: false },
    activeSnapshotId: { type: String },
    busy: { type: Boolean },
  };

  static styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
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
      max-width: 18rem;
    }
  `;

  snapshots: SnapshotRecord[] = [];
  activeSnapshotId = "";
  busy = false;

  #onSelect(e: Event): void {
    const snapshotId = (e.target as HTMLSelectElement).value;
    this.dispatchEvent(
      new CustomEvent<{ snapshotId: string }>("harness-select-snapshot", {
        detail: { snapshotId },
        bubbles: true,
        composed: true,
      }),
    );
  }

  override render() {
    const seeds = this.snapshots.filter((s) => s.isSeed);
    const custom = this.snapshots.filter((s) => !s.isSeed);

    return html`
      <label for="snapshot-select">Snapshot</label>
      <select
        id="snapshot-select"
        aria-label="Active harness snapshot"
        .value=${this.activeSnapshotId}
        ?disabled=${this.busy}
        @change=${this.#onSelect}
      >
        <optgroup label="Graduated Seed Ladder (L0–L4)">
          ${seeds.map(
            (s) => html`
              <option value=${s.snapshotId} ?selected=${s.snapshotId === this.activeSnapshotId}>
                ${s.name}
              </option>
            `,
          )}
        </optgroup>
        ${
          custom.length > 0
            ? html`
                <optgroup label="User Snapshots">
                  ${custom.map(
                    (s) => html`
                      <option
                        value=${s.snapshotId}
                        ?selected=${s.snapshotId === this.activeSnapshotId}
                      >
                        ${s.name}
                      </option>
                    `,
                  )}
                </optgroup>
              `
            : ""
        }
      </select>
    `;
  }
}

if (!customElements.get("harness-snapshot-selector")) {
  customElements.define("harness-snapshot-selector", HarnessSnapshotSelector);
}
