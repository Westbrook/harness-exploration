/**
 * Ensures at most one active local turn runs at a time on a single-GPU Ollama host
 * and tracks per-run AbortControllers for user-initiated cancellation.
 */
export class ActiveRunGuard {
  #activeRunId: string | null = null;
  #activeController: AbortController | null = null;

  acquire(runId: string): AbortController {
    if (this.#activeRunId !== null) {
      throw new Error(
        `Another turn is already running (${this.#activeRunId}). Cancel or wait for it to finish.`,
      );
    }
    const controller = new AbortController();
    this.#activeRunId = runId;
    this.#activeController = controller;
    return controller;
  }

  cancel(runId: string): boolean {
    if (this.#activeRunId !== runId || !this.#activeController) {
      return false;
    }
    this.#activeController.abort();
    return true;
  }

  forceCancelActive(): string | null {
    const activeId = this.#activeRunId;
    if (!activeId) {
      return null;
    }
    this.#activeController?.abort();
    this.#activeRunId = null;
    this.#activeController = null;
    return activeId;
  }

  release(runId: string): void {
    if (this.#activeRunId === runId) {
      this.#activeRunId = null;
      this.#activeController = null;
    }
  }

  get activeRunId(): string | null {
    return this.#activeRunId;
  }
}
