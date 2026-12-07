import "@en-reve/elements/define/alert.js";
import "@en-reve/elements/define/badge.js";
import "@en-reve/elements/define/button.js";
import "@en-reve/elements/define/select.js";
import "@en-reve/elements/define/select-option.js";
import "@en-reve/elements/define/toolbar.js";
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
import type { LaunchLabDetail } from "./harness-learning-guide.js";
import "./harness-learning-guide.js";
import "./harness-run-switcher.js";
import "./harness-run-view.js";
import "./harness-snapshot-selector.js";

type ThemePreference = "system" | "light" | "dark";
const THEME_STORAGE_KEY = "harness-theme-preference";

export class HarnessWorkbench extends LitElement {
  static properties = {
    snapshots: { state: true },
    runs: { state: true },
    starterPrompts: { state: true },
    readiness: { state: true },
    bannerError: { state: true },
    activeServerRunId: { state: true },
    guideOpen: { state: true },
    theme: { state: true },
  };

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
      box-sizing: border-box;
      background: var(--en-color-canvas);
      color: var(--en-color-text);
      font-family: var(--en-font-body-family);
    }

    header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding: 0.65rem 1rem;
      background: var(--en-color-surface);
      border-bottom: 1px solid var(--en-surface-border-color);
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .brand h1 {
      font-size: 1.05rem;
      margin: 0;
      color: var(--en-color-text);
    }

    .controls {
      display: flex;
      align-items: flex-end;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .theme-select {
      min-width: 8rem;
    }

    .alert-bar {
      padding: 0.5rem 1rem 0;
    }

    .alert-actions {
      margin-top: 0.4rem;
      display: flex;
      gap: 0.5rem;
    }

    main {
      flex: 1;
      min-height: 0;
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
  activeServerRunId: string | null = null;
  guideOpen = false;
  theme: ThemePreference = "system";

  override connectedCallback(): void {
    super.connectedCallback();
    this.#initTheme();
    this.#unsubStore = this.#store.subscribe(() => this.requestUpdate());
    void this.#bootstrap();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unsubStore?.();
    this.#store.disconnectStream();
  }

  #initTheme(): void {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") {
        this.theme = saved;
      }
    }
    this.#applyTheme(this.theme);
  }

  #applyTheme(pref: ThemePreference): void {
    if (typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    if (pref === "system") {
      delete root.dataset.enTheme;
      root.style.colorScheme = "light dark";
    } else {
      root.dataset.enTheme = pref;
      root.style.colorScheme = pref;
    }
  }

  #onThemeChange(e: Event): void {
    const target = e.target as HTMLElement & { value?: string };
    const next = target.value;
    if (next !== "system" && next !== "light" && next !== "dark") {
      return;
    }
    this.theme = next;
    this.#applyTheme(next);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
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
      this.activeServerRunId = meta.activeRunId;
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

  async #onForceCancelActive(): Promise<void> {
    try {
      await this.#api.cancelActiveRun();
      this.activeServerRunId = null;
      this.bannerError = null;
      this.#store.error.set(null);
      this.#store.busy.set(false);
      this.runs = await this.#api.listRuns();
      const current = this.#store.run.get();
      if (current) {
        await this.#store.loadRun(current.runId);
      }
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onClearAndRetry(): Promise<void> {
    const currentSnap = this.#store.snapshot.get();
    if (!currentSnap) {
      return;
    }
    try {
      this.bannerError = null;
      await this.#api.cancelActiveRun();
      this.activeServerRunId = null;
      const freshRun = await this.#api.createRun({ snapshotId: currentSnap.snapshotId });
      this.runs = [
        freshRun,
        ...(await this.#api.listRuns()).filter((r) => r.runId !== freshRun.runId),
      ];
      await this.#store.loadRun(freshRun.runId);
    } catch (err) {
      this.bannerError = err instanceof Error ? err.message : String(err);
    }
  }

  async #onLaunchLab(e: CustomEvent<LaunchLabDetail>): Promise<void> {
    const { levelPrefix, prompt } = e.detail;
    const match = this.snapshots.find((s) => s.name.startsWith(levelPrefix));
    if (!match) {
      this.bannerError = `Seed snapshot starting with "${levelPrefix}" not found.`;
      return;
    }
    try {
      this.bannerError = null;
      this.guideOpen = false;
      await this.#api.cancelActiveRun();
      this.activeServerRunId = null;
      const newRun = await this.#api.createRun({ snapshotId: match.snapshotId });
      this.runs = [newRun, ...this.runs];
      await this.#store.loadRun(newRun.runId);
      await this.#store.sendMessage(prompt);
      this.runs = await this.#api.listRuns();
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
                  <en-badge>${this.readiness.mode}: ${this.readiness.modelTag}</en-badge>
                  <en-badge>${this.readiness.ok ? "ready" : "not ready"}</en-badge>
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

          <en-select
            class="theme-select"
            label="Theme"
            size="sm"
            .value=${this.theme}
            @en-change=${this.#onThemeChange}
          >
            <en-select-option value="system">System</en-select-option>
            <en-select-option value="light">Light</en-select-option>
            <en-select-option value="dark">Dark</en-select-option>
          </en-select>

          <en-toolbar label="Workbench actions">
            <en-button
              size="sm"
              @click=${() => {
                this.guideOpen = !this.guideOpen;
              }}
            >
              Learning Guide
            </en-button>
          </en-toolbar>
        </div>
      </header>

      ${
        this.activeServerRunId
          ? html`
              <div class="alert-bar">
                <en-alert open variant="warning">
                  <div>Run ${this.activeServerRunId} is currently active on the server.</div>
                  <div class="alert-actions">
                    <en-button size="sm" @click=${this.#onForceCancelActive}>
                      Force cancel active run
                    </en-button>
                  </div>
                </en-alert>
              </div>
            `
          : nothing
      }

      ${
        this.bannerError
          ? html`
              <div class="alert-bar">
                <en-alert open variant="danger">${this.bannerError}</en-alert>
              </div>
            `
          : nothing
      }

      <main
        @harness-fork-component=${this.#onForkComponent}
        @harness-save-memory=${this.#onSaveMemory}
        @harness-clear-and-retry=${this.#onClearAndRetry}
        @harness-force-cancel-active=${this.#onForceCancelActive}
      >
        <harness-run-view
          .store=${this.#store}
          .starterPrompts=${this.starterPrompts}
        ></harness-run-view>
      </main>

      <harness-learning-guide
        ?open=${this.guideOpen}
        ?busy=${busy}
        @harness-close-guide=${() => {
          this.guideOpen = false;
        }}
        @harness-launch-lab=${this.#onLaunchLab}
      ></harness-learning-guide>
    `;
  }
}

if (!customElements.get("harness-workbench")) {
  customElements.define("harness-workbench", HarnessWorkbench);
}
