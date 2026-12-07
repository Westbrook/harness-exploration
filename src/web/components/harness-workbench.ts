import "@en-reve/elements/define/alert.js";
import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import { css, html, LitElement, nothing } from "lit";
import type {
  ComponentKey,
  RunRecord,
  SnapshotRecord,
  StarterPromptEntry,
} from "../../shared/types.js";
import { HttpApiClient, type ReadinessResponse } from "../state/api-client.js";
import { RunStore } from "../state/run-store.js";
import type { ForkComponentDetail } from "./harness-component-card.js";
import "./harness-run-switcher.js";
import "./harness-run-view.js";
import "./harness-snapshot-selector.js";

export class HarnessWorkbench extends LitElement {
  static properties = {
    snapshots: { state: true },
    runs: { state: true },
    starterPrompts: { state: true },
    readiness: { state: true },
    bannerError: { state: true },
  };

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
      box-sizing: border-box;
      background: var(--en-color-surface-canvas, #f3f4f6);
      color: var(--en-color-text-default, #111827);
      font-family: var(--en-font-family-sans, system-ui, -apple-system, sans-serif);
    }

    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding: 0.65rem 1rem;
      background: var(--en-color-surface-default, #ffffff);
      border-bottom: 1px solid var(--en-color-border-subtle, #d1d5db);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .brand h1 {
      font-size: 1.05rem;
      margin: 0;
    }

    .controls {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    main {
      flex: 1;
      min-height: 0;
      padding: 0.5rem;
      box-sizing: border-box;
    }
  `;

  readonly #api = new HttpApiClient();
  readonly #store = new RunStore(this.#api);
  #unsubStore: (() => void) | null = null;

  snapshots: SnapshotRecord[] = [];
  runs: RunRecord[] = [];
  starterPrompts: StarterPromptEntry[] = [];
  readiness: ReadinessResponse | null = null;
  bannerError: string | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubStore = this.#store.subscribe(() => this.requestUpdate());
    void this.#bootstrap();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsubStore?.();
    this.#store.disconnectStream();
  }

  async #bootstrap(): Promise<void> {
    try {
      const [meta, ready, snaps, runs] = await Promise.all([
        this.#api.getMeta(),
        this.#api.getReady(),
        this.#api.listSnapshots(),
        this.#api.listRuns(),
      ]);
      this.starterPrompts = meta.starterPrompts;
      this.readiness = ready;
      this.snapshots = snaps;
      this.runs = runs;

      if (runs.length > 0) {
        await this.#store.loadRun(runs[0].runId);
      } else if (snaps.length > 0) {
        const defaultSnap = snaps.find((s) => s.name.startsWith("L4:")) ?? snaps[0];
        const created = await this.#api.createRun({ snapshotId: defaultSnap.snapshotId });
        this.runs = [created];
        await this.#store.loadRun(created.runId);
      }
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onSelectSnapshot(e: CustomEvent<{ snapshotId: string }>): Promise<void> {
    try {
      this.bannerError = null;
      const run = await this.#api.createRun({ snapshotId: e.detail.snapshotId });
      this.runs = [run, ...this.runs];
      await this.#store.loadRun(run.runId);
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onSelectRun(e: CustomEvent<{ runId: string }>): Promise<void> {
    try {
      this.bannerError = null;
      await this.#store.loadRun(e.detail.runId);
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onForkComponent(e: CustomEvent<ForkComponentDetail>): Promise<void> {
    const currentSnap = this.#store.snapshot.get();
    const currentRun = this.#store.run.get();
    if (!currentSnap || !currentRun) {
      return;
    }

    const detail = e.detail;
    try {
      this.bannerError = null;
      const nextDisabled = new Set<ComponentKey>(currentSnap.disabledComponents);
      if (detail.disabled === true) {
        nextDisabled.add(detail.component);
      } else if (detail.disabled === false) {
        nextDisabled.delete(detail.component);
      }

      const labelSuffix =
        detail.disabled !== undefined
          ? `${detail.component} ${detail.disabled ? "disabled" : "enabled"}`
          : `edited ${detail.component}`;

      const forkedSnap = await this.#api.createSnapshot({
        parentSnapshotId: currentSnap.snapshotId,
        name: `${currentSnap.name} (${labelSuffix})`,
        description: `Forked from ${currentSnap.snapshotId}`,
        edits:
          detail.relPath !== ""
            ? [{ component: detail.component, relPath: detail.relPath, content: detail.content }]
            : [],
        disabledComponents: Array.from(nextDisabled),
      });

      this.snapshots = [...this.snapshots, forkedSnap];
      const newRun = await this.#api.createRun({
        snapshotId: forkedSnap.snapshotId,
        parentRunId: currentRun.runId,
      });
      this.runs = [newRun, ...this.runs];
      const promptToReplay = detail.replayPrompt ? this.#store.lastUserMessage : null;
      await this.#store.loadRun(newRun.runId);

      if (promptToReplay) {
        await this.#store.sendMessage(promptToReplay);
        this.runs = await this.#api.listRuns();
      }
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onSaveMemory(): Promise<void> {
    const currentRun = this.#store.run.get();
    if (!currentRun) {
      return;
    }
    try {
      this.bannerError = null;
      const saved = await this.#api.saveMemorySnapshot(currentRun.runId);
      this.snapshots = [...this.snapshots, saved];
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  override render() {
    const activeRun = this.#store.run.get();
    const busy = this.#store.busy.get();

    return html`
      <header>
        <div class="brand">
          <h1>8-Component Agent Harness Workbench</h1>
          ${
            this.readiness
              ? html`
                  <en-badge>
                    ${this.readiness.mode}: ${this.readiness.modelTag}
                  </en-badge>
                  <en-badge>
                    ${this.readiness.ok ? "ready" : "not ready"}
                  </en-badge>
                `
              : nothing
          }
        </div>
        <div class="controls">
          <harness-snapshot-selector
            .snapshots=${this.snapshots}
            .activeSnapshotId=${activeRun?.snapshotId ?? ""}
            .busy=${busy}
            @harness-select-snapshot=${this.#onSelectSnapshot}
          ></harness-snapshot-selector>
          <harness-run-switcher
            .runs=${this.runs}
            .activeRunId=${activeRun?.runId ?? ""}
            .busy=${busy}
            @harness-select-run=${this.#onSelectRun}
          ></harness-run-switcher>
        </div>
      </header>

      ${this.bannerError ? html`<en-alert open variant="danger">${this.bannerError}</en-alert>` : nothing}

      <main
        @harness-fork-component=${this.#onForkComponent}
        @harness-save-memory=${this.#onSaveMemory}
      >
        <harness-run-view
          .store=${this.#store}
          .starterPrompts=${this.starterPrompts}
        ></harness-run-view>
      </main>
    `;
  }
}

if (!customElements.get("harness-workbench")) {
  customElements.define("harness-workbench", HarnessWorkbench);
}
