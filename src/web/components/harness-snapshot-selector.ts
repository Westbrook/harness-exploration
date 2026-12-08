import "@en-reve/elements/define/select.js";
import "@en-reve/elements/define/select-option.js";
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
      width: 15rem;
      min-width: 15rem;
      max-width: 15rem;
    }
  `;

  snapshots: SnapshotRecord[] = [];
  activeSnapshotId = "";
  busy = false;

  #onSelect(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    const snapshotId = target.value ?? "";
    if (!snapshotId || snapshotId === this.activeSnapshotId) {
      return;
    }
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
    const ordered = [...seeds, ...custom];

    return html`
      <en-select
        label="Snapshot"
        size="sm"
        .value=${this.activeSnapshotId}
        ?disabled=${this.busy}
        @en-change=${this.#onSelect}
      >
        ${ordered.map(
          (s) => html`
            <en-select-option value=${s.snapshotId}>
              ${s.isSeed ? s.name : `[User] ${s.name}`}
            </en-select-option>
          `,
        )}
      </en-select>
    `;
  }
}

if (!customElements.get("harness-snapshot-selector")) {
  customElements.define("harness-snapshot-selector", HarnessSnapshotSelector);
}
