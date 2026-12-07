import fs from "node:fs";
import path from "node:path";
import type { ComponentKey, TrajectoryEvent, TrajectoryEventType } from "../../shared/types.js";
import { redactValue } from "./redactor.js";

export type TrajectorySubscriber = (event: TrajectoryEvent) => void;

export interface AppendEventInput {
  runId: string;
  turnId: string;
  stepId: string;
  parentStepId?: string | null;
  snapshotId: string;
  eventType: TrajectoryEventType;
  component: ComponentKey | "system";
  secondaryComponent?: ComponentKey;
  payload: Record<string, unknown>;
}

export class TrajectoryLogger {
  readonly #dataDir: string;
  readonly #seqByRun = new Map<string, number>();
  readonly #subscribers = new Map<string, Set<TrajectorySubscriber>>();

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  trajectoryPath(runId: string): string {
    return path.join(this.#dataDir, "runs", runId, "trajectory.jsonl");
  }

  #nextSeq(runId: string): number {
    let current = this.#seqByRun.get(runId);
    if (current === undefined) {
      const existing = this.readAll(runId);
      current = existing.length > 0 ? existing[existing.length - 1].seq : 0;
    }
    const next = current + 1;
    this.#seqByRun.set(runId, next);
    return next;
  }

  append(input: AppendEventInput): TrajectoryEvent {
    const filePath = this.trajectoryPath(input.runId);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    const event: TrajectoryEvent = {
      schema_version: 1,
      seq: this.#nextSeq(input.runId),
      timestamp: new Date().toISOString(),
      run_id: input.runId,
      turn_id: input.turnId,
      step_id: input.stepId,
      parent_step_id: input.parentStepId ?? null,
      snapshot_id: input.snapshotId,
      event_type: input.eventType,
      component: input.component,
      ...(input.secondaryComponent ? { secondary_component: input.secondaryComponent } : {}),
      payload: redactValue(input.payload),
    };

    fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, "utf8");

    const subs = this.#subscribers.get(input.runId);
    if (subs) {
      for (const fn of subs) {
        try {
          fn(event);
        } catch {
          // Isolate subscriber failures from trajectory persistence
        }
      }
    }

    return event;
  }

  readAll(runId: string): TrajectoryEvent[] {
    const filePath = this.trajectoryPath(runId);
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split("\n");
    const events: TrajectoryEvent[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line === "") {
        continue;
      }
      try {
        events.push(JSON.parse(line) as TrajectoryEvent);
      } catch {
        // Tolerate truncated trailing JSON line after abrupt crash
        if (i === lines.length - 1 || lines.slice(i + 1).every((l) => l.trim() === "")) {
          break;
        }
      }
    }
    return events;
  }

  readAfterSeq(runId: string, afterSeq: number): TrajectoryEvent[] {
    return this.readAll(runId).filter((e) => e.seq > afterSeq);
  }

  subscribe(runId: string, subscriber: TrajectorySubscriber): () => void {
    let subs = this.#subscribers.get(runId);
    if (!subs) {
      subs = new Set();
      this.#subscribers.set(runId, subs);
    }
    subs.add(subscriber);
    return () => {
      subs?.delete(subscriber);
      if (subs && subs.size === 0) {
        this.#subscribers.delete(runId);
      }
    };
  }
}
