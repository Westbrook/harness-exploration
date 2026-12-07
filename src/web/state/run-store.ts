import { Signal } from "signal-polyfill";
import {
  COMPONENT_KEYS,
  type ComponentKey,
  type OllamaMetrics,
  type RunRecord,
  type SnapshotWithFiles,
  type TrajectoryEvent,
  type TurnRecord,
} from "../../shared/types.js";
import type { ApiClient } from "./api-client.js";

export interface ComponentStepSummary {
  stepId: string;
  approxTokens: number;
  truncated: boolean;
  preview: string;
  eventTypes: string[];
}

export interface ComponentAttribution {
  component: ComponentKey;
  status: "active" | "idle" | "disabled";
  approxTokens: number;
  truncated: boolean;
  eventCount: number;
  offered: string[];
  invoked: string[];
  steps: ComponentStepSummary[];
  events: TrajectoryEvent[];
  deltaSummary: string | null;
}

export interface RunMetricsSummary {
  totalApproxTokens: number;
  actualPromptEvalCount: number;
  actualEvalCount: number;
  doneReason: string | null;
}

function computeComponentAttribution(
  component: ComponentKey,
  snapshot: SnapshotWithFiles | null,
  events: TrajectoryEvent[],
  parentEvents: TrajectoryEvent[],
  hasParent: boolean,
): ComponentAttribution {
  const disabled = snapshot ? snapshot.disabledComponents.includes(component) : false;
  if (disabled) {
    return {
      component,
      status: "disabled",
      approxTokens: 0,
      truncated: false,
      eventCount: 0,
      offered: [],
      invoked: [],
      steps: [],
      events: [],
      deltaSummary: computeDelta(component, 0, 0, parentEvents, hasParent),
    };
  }

  let approxTokens = 0;
  let truncated = false;
  const offeredSet = new Set<string>();
  const invokedSet = new Set<string>();
  const stepMap = new Map<string, ComponentStepSummary>();
  const relatedEvents: TrajectoryEvent[] = [];

  for (const ev of events) {
    if (ev.event_type === "envelope_assembled") {
      const payload = ev.payload as {
        segments?: Array<{
          component: ComponentKey;
          approxTokens: number;
          truncated: boolean;
          preview: string;
        }>;
        offered?: {
          subagents?: Array<{ name: string }>;
          skills?: Array<{ name: string }>;
          scripts?: Array<{ name: string }>;
        };
      };
      if (component === "subagents" && payload.offered?.subagents) {
        for (const item of payload.offered.subagents) offeredSet.add(item.name);
      }
      if (component === "skills" && payload.offered?.skills) {
        for (const item of payload.offered.skills) offeredSet.add(item.name);
      }
      if (component === "scripts" && payload.offered?.scripts) {
        for (const item of payload.offered.scripts) offeredSet.add(item.name);
      }

      for (const seg of payload.segments ?? []) {
        if (seg.component === component) {
          approxTokens = Math.max(approxTokens, seg.approxTokens);
          if (seg.truncated) truncated = true;
          const existing = stepMap.get(ev.step_id);
          if (!existing) {
            stepMap.set(ev.step_id, {
              stepId: ev.step_id,
              approxTokens: seg.approxTokens,
              truncated: seg.truncated,
              preview: seg.preview,
              eventTypes: ["envelope_assembled"],
            });
          } else {
            existing.approxTokens += seg.approxTokens;
            existing.truncated = existing.truncated || seg.truncated;
          }
        }
      }
    }

    if (ev.component === component || ev.secondary_component === component) {
      relatedEvents.push(ev);
      if (ev.event_type === "budget_truncated") {
        truncated = true;
      }
      if (ev.event_type === "tool_executed" || ev.event_type === "subagent_started") {
        const args = ev.payload.args as Record<string, unknown> | undefined;
        const name = (args?.name as string | undefined) || (ev.payload.name as string | undefined);
        if (name) invokedSet.add(name);
      }
      const existing = stepMap.get(ev.step_id);
      if (existing) {
        existing.eventTypes.push(ev.event_type);
      } else {
        stepMap.set(ev.step_id, {
          stepId: ev.step_id,
          approxTokens: 0,
          truncated: ev.event_type === "budget_truncated",
          preview: JSON.stringify(ev.payload).slice(0, 300),
          eventTypes: [ev.event_type],
        });
      }
    }
  }

  const hasActivity = approxTokens > 0 || relatedEvents.length > 0;
  return {
    component,
    status: hasActivity ? "active" : "idle",
    approxTokens,
    truncated,
    eventCount: relatedEvents.length,
    offered: Array.from(offeredSet),
    invoked: Array.from(invokedSet),
    steps: Array.from(stepMap.values()),
    events: relatedEvents,
    deltaSummary: computeDelta(
      component,
      approxTokens,
      relatedEvents.length,
      parentEvents,
      hasParent,
    ),
  };
}

function computeDelta(
  component: ComponentKey,
  tokens: number,
  eventCount: number,
  parentEvents: TrajectoryEvent[],
  hasParent: boolean,
): string | null {
  if (!hasParent) {
    return null;
  }
  let parentTokens = 0;
  let parentCount = 0;
  for (const ev of parentEvents) {
    if (ev.event_type === "envelope_assembled") {
      const segs =
        (ev.payload.segments as Array<{ component: ComponentKey; approxTokens: number }>) ?? [];
      for (const seg of segs) {
        if (seg.component === component) {
          parentTokens = Math.max(parentTokens, seg.approxTokens);
        }
      }
    }
    if (ev.component === component || ev.secondary_component === component) {
      parentCount += 1;
    }
  }
  const dTok = tokens - parentTokens;
  const dEvt = eventCount - parentCount;
  if (dTok === 0 && dEvt === 0) {
    return "unchanged vs parent";
  }
  const tokStr = `${dTok >= 0 ? "+" : ""}${dTok} tok`;
  const evtStr = `${dEvt >= 0 ? "+" : ""}${dEvt} evt`;
  return `${tokStr}, ${evtStr}`;
}

/**
 * Instantiable, run-scoped signal store (no module-level singletons).
 * Multiple RunStore instances can back independent <harness-run-view> components side by side.
 */
export class RunStore {
  readonly #api: ApiClient;
  #eventSource: EventSource | null = null;
  #lastSeq = 0;
  #listeners = new Set<() => void>();

  readonly run = new Signal.State<RunRecord | null>(null);
  readonly snapshot = new Signal.State<SnapshotWithFiles | null>(null);
  readonly turns = new Signal.State<TurnRecord[]>([]);
  readonly events = new Signal.State<TrajectoryEvent[]>([]);
  readonly parentEvents = new Signal.State<TrajectoryEvent[]>([]);
  readonly error = new Signal.State<string | null>(null);
  readonly busy = new Signal.State<boolean>(false);

  readonly attributions = new Signal.Computed<Record<ComponentKey, ComponentAttribution>>(() => {
    const snap = this.snapshot.get();
    const evs = this.events.get();
    const parentEvs = this.parentEvents.get();
    const hasParent = Boolean(this.run.get()?.parentRunId);
    const out = {} as Record<ComponentKey, ComponentAttribution>;
    for (const key of COMPONENT_KEYS) {
      out[key] = computeComponentAttribution(key, snap, evs, parentEvs, hasParent);
    }
    return out;
  });

  readonly metrics = new Signal.Computed<RunMetricsSummary>(() => {
    const evs = this.events.get();
    let totalApproxTokens = 0;
    let actualPromptEvalCount = 0;
    let actualEvalCount = 0;
    let doneReason: string | null = null;
    for (const ev of evs) {
      if (ev.event_type === "envelope_assembled") {
        totalApproxTokens = Math.max(totalApproxTokens, Number(ev.payload.totalApproxTokens ?? 0));
      }
      if (ev.event_type === "model_response") {
        const m = ev.payload.metrics as OllamaMetrics | undefined;
        if (m) {
          actualPromptEvalCount = Math.max(actualPromptEvalCount, m.promptEvalCount);
          actualEvalCount += m.evalCount;
          doneReason = m.doneReason;
        }
      }
    }
    return { totalApproxTokens, actualPromptEvalCount, actualEvalCount, doneReason };
  });

  constructor(api: ApiClient) {
    this.#api = api;
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #notify(): void {
    for (const fn of this.#listeners) {
      fn();
    }
  }

  async loadRun(runId: string): Promise<void> {
    this.disconnectStream();
    this.error.set(null);
    const detail = await this.#api.getRunDetail(runId);
    this.run.set(detail.run);
    this.snapshot.set(detail.snapshot);
    this.turns.set(detail.turns);
    this.events.set(detail.events);
    this.#lastSeq = detail.events.length > 0 ? detail.events[detail.events.length - 1].seq : 0;
    this.busy.set(detail.run.status === "running");

    if (detail.run.parentRunId) {
      try {
        const parent = await this.#api.getRunDetail(detail.run.parentRunId);
        this.parentEvents.set(parent.events);
      } catch {
        this.parentEvents.set([]);
      }
    } else {
      this.parentEvents.set([]);
    }

    this.connectStream(runId);
    this.#notify();
  }

  async applyIncomingEvent(event: TrajectoryEvent): Promise<void> {
    const currentRun = this.run.get();
    if (!currentRun || event.run_id !== currentRun.runId) {
      return;
    }

    // Detect seq gap and trigger catch-up fetch
    if (event.seq > this.#lastSeq + 1) {
      const missed = await this.#api.fetchEventsAfterSeq(currentRun.runId, this.#lastSeq);
      const merged = [...this.events.get()];
      for (const m of missed) {
        if (!merged.some((e) => e.seq === m.seq)) {
          merged.push(m);
        }
      }
      merged.sort((a, b) => a.seq - b.seq);
      this.events.set(merged);
      this.#lastSeq = merged.length > 0 ? merged[merged.length - 1].seq : this.#lastSeq;
    } else if (event.seq > this.#lastSeq) {
      this.events.set([...this.events.get(), event]);
      this.#lastSeq = event.seq;
    }

    if (event.event_type === "run_finished" || event.event_type === "run_error") {
      const detail = await this.#api.getRunDetail(currentRun.runId);
      this.run.set(detail.run);
      this.turns.set(detail.turns);
      this.busy.set(false);
    }

    this.#notify();
  }

  connectStream(runId: string): void {
    if (typeof EventSource === "undefined") {
      return;
    }
    this.disconnectStream();
    const es = new EventSource(
      `/api/runs/${encodeURIComponent(runId)}/events?after_seq=${this.#lastSeq}`,
    );
    const eventTypes = [
      "run_started",
      "envelope_assembled",
      "budget_truncated",
      "budget_overflow",
      "model_request",
      "model_response",
      "tool_call_invalid",
      "tool_executed",
      "plugin_hook",
      "subagent_started",
      "subagent_finished",
      "memory_updated",
      "run_finished",
      "run_error",
    ];
    for (const type of eventTypes) {
      es.addEventListener(type, (msg) => {
        const data = (msg as MessageEvent).data;
        if (typeof data === "string") {
          try {
            const parsed = JSON.parse(data) as TrajectoryEvent;
            void this.applyIncomingEvent(parsed);
          } catch {
            // Ignore malformed SSE frames
          }
        }
      });
    }
    this.#eventSource = es;
  }

  disconnectStream(): void {
    if (this.#eventSource) {
      this.#eventSource.close();
      this.#eventSource = null;
    }
  }

  async sendMessage(message: string): Promise<void> {
    const currentRun = this.run.get();
    if (!currentRun) {
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    this.#notify();
    try {
      await this.#api.sendTurn(currentRun.runId, message);
      // Refresh immediately in case stub mode finished before SSE attached
      const detail = await this.#api.getRunDetail(currentRun.runId);
      this.run.set(detail.run);
      this.turns.set(detail.turns);
      this.events.set(detail.events);
      this.#lastSeq = detail.events.length > 0 ? detail.events[detail.events.length - 1].seq : 0;
      if (detail.run.status !== "running") {
        this.busy.set(false);
      }
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
      this.busy.set(false);
    }
    this.#notify();
  }

  async cancel(): Promise<void> {
    const currentRun = this.run.get();
    if (!currentRun) {
      return;
    }
    await this.#api.cancelRun(currentRun.runId);
    this.#notify();
  }

  get lastUserMessage(): string | null {
    const list = this.turns.get();
    return list.length > 0 ? list[list.length - 1].userMessage : null;
  }
}
