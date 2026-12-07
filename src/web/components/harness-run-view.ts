import { css, html, LitElement } from "lit";
import type { StarterPromptEntry } from "../../shared/types.js";
import type { RunStore } from "../state/run-store.js";
import "./harness-chat-pane.js";
import "./harness-inspector-pane.js";

/**
 * Run-scoped workbench view pairing live chat with the 8-component inspector.
 * Accepts an injected RunStore so multiple <harness-run-view> instances can mount
 * side by side in a future comparison layout without shared state.
 */
export class HarnessRunView extends LitElement {
  static properties = {
    store: { attribute: false },
    starterPrompts: { attribute: false },
  };

  static styles = css`
    :host {
      display: grid;
      grid-template-columns: minmax(320px, 1fr) minmax(380px, 1.25fr);
      gap: 0.75rem;
      height: 100%;
      min-height: 0;
    }

    @media (max-width: 900px) {
      :host {
        grid-template-columns: 1fr;
      }
    }
  `;

  store: RunStore | null = null;
  starterPrompts: StarterPromptEntry[] = [];

  override render() {
    return html`
      <harness-chat-pane
        .store=${this.store}
        .starterPrompts=${this.starterPrompts}
      ></harness-chat-pane>
      <harness-inspector-pane .store=${this.store}></harness-inspector-pane>
    `;
  }
}

if (!customElements.get("harness-run-view")) {
  customElements.define("harness-run-view", HarnessRunView);
}
