import "@en-reve/elements/define/split-view.js";
import { css, html, LitElement } from "lit";
import type { StarterPromptEntry } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";
import "./harness-chat-pane.js";
import "./harness-inspector-pane.js";

/**
 * Run-scoped workbench view pairing live chat with the 8-component inspector
 * inside an En Reve en-split-view.
 */
export class HarnessRunView extends LitElement {
  static properties = {
    store: { attribute: false },
    starterPrompts: { attribute: false },
  };

  static styles = css`
    :host {
      display: block;
      height: 100%;
      min-height: 0;
    }

    en-split-view {
      height: 100%;
      width: 100%;
    }

    en-split-view::part(base) {
      grid-template-rows: minmax(0, 1fr);
    }
  `;

  store: RunStore | null = null;
  starterPrompts: StarterPromptEntry[] = [];

  override render() {
    return html`
      <en-split-view
        label="Chat and 8-Component Inspector"
        primary-label="Live Agent Chat"
        secondary-label="8-Component Inspector"
        value="45"
        min="25"
        max="75"
      >
        <harness-chat-pane
          slot="primary"
          .store=${this.store}
          .starterPrompts=${this.starterPrompts}
        ></harness-chat-pane>
        <harness-inspector-pane
          slot="secondary"
          .store=${this.store}
        ></harness-inspector-pane>
      </en-split-view>
    `;
  }
}

if (!customElements.get("harness-run-view")) {
  customElements.define("harness-run-view", HarnessRunView);
}
