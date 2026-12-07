import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import type Database from "better-sqlite3";
import type {
  CreateSnapshotRequest,
  RunConfigOverrides,
  RunDetailResponse,
  StarterPromptEntry,
} from "../../shared/types.js";
import { clampRunConfig, type ServerConfig } from "../config.js";
import type { ActiveRunGuard } from "../model/active-run-guard.js";
import type { ModelClient } from "../model/model-client.js";
import type { TurnEngine } from "../runtime/turn-engine.js";
import { checkDatabaseWritable } from "../storage/db.js";
import type { SnapshotStore } from "../storage/snapshot-store.js";
import type { TrajectoryLogger } from "../telemetry/trajectory-logger.js";

export interface HttpServerDependencies {
  config: ServerConfig;
  db: Database.Database;
  store: SnapshotStore;
  logger: TrajectoryLogger;
  modelClient: ModelClient;
  activeRunGuard: ActiveRunGuard;
  turnEngine: TurnEngine;
  starterPrompts: StarterPromptEntry[];
  staticWebDir?: string;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > 2 * 1024 * 1024) {
      throw new Error("Request body exceeds 2MB limit");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (raw === "") {
    return {} as T;
  }
  return JSON.parse(raw) as T;
}

export function createHarnessServer(deps: HttpServerDependencies): http.Server {
  return http.createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const parsedUrl = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = parsedUrl.pathname;

    try {
      // Health & Readiness
      if (method === "GET" && pathname === "/healthz") {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "GET" && pathname === "/readyz") {
        const dbOk = checkDatabaseWritable(deps.db);
        const modelOk =
          deps.config.modelClientMode === "stub"
            ? { ok: true }
            : await deps.modelClient.preflight(deps.config.ollamaModel);
        const ready = dbOk && modelOk.ok;
        sendJson(res, ready ? 200 : 503, {
          ok: ready,
          db: dbOk,
          model: modelOk,
          mode: deps.config.modelClientMode,
          modelTag: deps.config.ollamaModel,
        });
        return;
      }

      // Starter prompts & server info
      if (method === "GET" && pathname === "/api/meta") {
        sendJson(res, 200, {
          modelTag: deps.config.ollamaModel,
          modelClientMode: deps.config.modelClientMode,
          activeRunId: deps.activeRunGuard.activeRunId,
          defaults: deps.config.defaults,
          ceilings: deps.config.ceilings,
          starterPrompts: deps.starterPrompts,
        });
        return;
      }

      // Force-cancel whichever run is currently active
      if (method === "POST" && pathname === "/api/runs/active/cancel") {
        const cancelledRunId = deps.activeRunGuard.forceCancelActive();
        if (cancelledRunId) {
          deps.store.updateRunStatus(cancelledRunId, "cancelled", true);
        }
        sendJson(res, 200, { cancelled: cancelledRunId !== null, runId: cancelledRunId });
        return;
      }

      // Snapshots
      if (method === "GET" && pathname === "/api/snapshots") {
        sendJson(res, 200, { snapshots: deps.store.listSnapshots() });
        return;
      }

      const snapMatch = /^\/api\/snapshots\/([^/]+)$/.exec(pathname);
      if (method === "GET" && snapMatch) {
        const snap = deps.store.getSnapshotWithFiles(decodeURIComponent(snapMatch[1]));
        if (!snap) {
          sendJson(res, 404, { error: "Snapshot not found" });
          return;
        }
        sendJson(res, 200, { snapshot: snap });
        return;
      }

      if (method === "POST" && pathname === "/api/snapshots") {
        const body = await readJsonBody<CreateSnapshotRequest>(req);
        if (!body.name || typeof body.name !== "string") {
          sendJson(res, 400, { error: "Snapshot name is required" });
          return;
        }
        const created = deps.store.createSnapshot({
          parentSnapshotId: body.parentSnapshotId ?? null,
          name: body.name,
          description: body.description ?? "",
          edits: Array.isArray(body.edits) ? body.edits : [],
          disabledComponents: body.disabledComponents,
        });
        sendJson(res, 201, { snapshot: created });
        return;
      }

      // Runs
      if (method === "GET" && pathname === "/api/runs") {
        sendJson(res, 200, { runs: deps.store.listRuns() });
        return;
      }

      if (method === "POST" && pathname === "/api/runs") {
        const body = await readJsonBody<{
          snapshotId?: string;
          parentRunId?: string | null;
          modelTag?: string;
          configOverrides?: RunConfigOverrides;
        }>(req);
        if (!body.snapshotId) {
          sendJson(res, 400, { error: "snapshotId is required" });
          return;
        }
        const config = clampRunConfig(
          deps.config.defaults,
          deps.config.ceilings,
          body.configOverrides,
        );
        const run = deps.store.createRun({
          snapshotId: body.snapshotId,
          parentRunId: body.parentRunId ?? null,
          modelTag: body.modelTag?.trim() || deps.config.ollamaModel,
          config,
        });
        sendJson(res, 201, { run });
        return;
      }

      const runMatch = /^\/api\/runs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && runMatch) {
        const runId = decodeURIComponent(runMatch[1]);
        const run = deps.store.getRun(runId);
        if (!run) {
          sendJson(res, 404, { error: "Run not found" });
          return;
        }
        const snapshot = deps.store.getSnapshotWithFiles(run.snapshotId);
        if (!snapshot) {
          sendJson(res, 404, { error: "Snapshot for run not found" });
          return;
        }
        const detail: RunDetailResponse = {
          run,
          snapshot,
          turns: deps.store.listTurns(runId),
          events: deps.logger.readAll(runId),
        };
        sendJson(res, 200, detail);
        return;
      }

      const turnsMatch = /^\/api\/runs\/([^/]+)\/turns$/.exec(pathname);
      if (method === "POST" && turnsMatch) {
        const runId = decodeURIComponent(turnsMatch[1]);
        const body = await readJsonBody<{ message?: string }>(req);
        if (!body.message || typeof body.message !== "string" || body.message.trim() === "") {
          sendJson(res, 400, { error: "message is required" });
          return;
        }
        const run = deps.store.getRun(runId);
        if (!run) {
          sendJson(res, 404, { error: "Run not found" });
          return;
        }
        if (deps.activeRunGuard.activeRunId !== null) {
          sendJson(res, 409, {
            error: `Run ${deps.activeRunGuard.activeRunId} is currently active`,
            activeRunId: deps.activeRunGuard.activeRunId,
          });
          return;
        }

        // Fire turn execution asynchronously while returning 202 so SSE streams live progress
        const message = body.message.trim();
        void deps.turnEngine.executeTurn(runId, message).catch((err) => {
          console.error(
            JSON.stringify({
              level: "error",
              event: "turn_execution_unhandled",
              runId,
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        });
        sendJson(res, 202, { accepted: true, runId });
        return;
      }

      const cancelMatch = /^\/api\/runs\/([^/]+)\/cancel$/.exec(pathname);
      if (method === "POST" && cancelMatch) {
        const runId = decodeURIComponent(cancelMatch[1]);
        const cancelled = deps.activeRunGuard.cancel(runId);
        if (cancelled) {
          deps.activeRunGuard.release(runId);
          deps.store.updateRunStatus(runId, "cancelled", true);
        }
        sendJson(res, 200, { cancelled, runId });
        return;
      }

      const saveMemMatch = /^\/api\/runs\/([^/]+)\/save-memory-snapshot$/.exec(pathname);
      if (method === "POST" && saveMemMatch) {
        const runId = decodeURIComponent(saveMemMatch[1]);
        const run = deps.store.getRun(runId);
        if (!run) {
          sendJson(res, 404, { error: "Run not found" });
          return;
        }
        const deltaMemoryPath = path.join(
          deps.config.dataDir,
          run.deltaRelPath,
          "LongTermMEMORY.md",
        );
        const content = fs.existsSync(deltaMemoryPath)
          ? fs.readFileSync(deltaMemoryPath, "utf8")
          : "";
        const body = await readJsonBody<{ name?: string }>(req);
        const created = deps.store.createSnapshot({
          parentSnapshotId: run.snapshotId,
          name: body.name?.trim() || `Memory snapshot from ${run.runId}`,
          description: `Saved LongTermMEMORY.md from run ${run.runId}`,
          edits: [{ component: "memory", relPath: "LongTermMEMORY.md", content }],
        });
        sendJson(res, 201, { snapshot: created });
        return;
      }

      // SSE Stream with Last-Event-ID and ?after_seq=N catch-up
      const eventsMatch = /^\/api\/runs\/([^/]+)\/events$/.exec(pathname);
      if (method === "GET" && eventsMatch) {
        const runId = decodeURIComponent(eventsMatch[1]);
        const run = deps.store.getRun(runId);
        if (!run) {
          sendJson(res, 404, { error: "Run not found" });
          return;
        }

        const headerLastId = req.headers["last-event-id"];
        const queryAfter = parsedUrl.searchParams.get("after_seq");
        const afterSeq = Number.parseInt(
          queryAfter ?? (typeof headerLastId === "string" ? headerLastId : "0"),
          10,
        );
        const startSeq = Number.isFinite(afterSeq) && afterSeq >= 0 ? afterSeq : 0;

        // If client explicitly asks for JSON catch-up
        if (parsedUrl.searchParams.get("format") === "json") {
          sendJson(res, 200, { events: deps.logger.readAfterSeq(runId, startSeq) });
          return;
        }

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });

        const sendEvent = (event: { seq: number; event_type: string }): void => {
          res.write(
            `id: ${event.seq}\nevent: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`,
          );
        };

        let lastSent = startSeq;
        for (const ev of deps.logger.readAfterSeq(runId, startSeq)) {
          sendEvent(ev);
          lastSent = ev.seq;
        }

        const unsub = deps.logger.subscribe(runId, (ev) => {
          if (ev.seq > lastSent) {
            sendEvent(ev);
            lastSent = ev.seq;
          }
        });

        const heartbeat = setInterval(() => {
          res.write(": heartbeat\n\n");
        }, 15_000);

        req.on("close", () => {
          clearInterval(heartbeat);
          unsub();
        });
        return;
      }

      // Static built web assets (production / Playwright)
      if (method === "GET" && deps.staticWebDir && fs.existsSync(deps.staticWebDir)) {
        const safeRel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const candidate = path.resolve(deps.staticWebDir, safeRel);
        if (
          candidate.startsWith(path.resolve(deps.staticWebDir)) &&
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile()
        ) {
          const ext = path.extname(candidate);
          res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
          fs.createReadStream(candidate).pipe(res);
          return;
        }
        const indexHtml = path.join(deps.staticWebDir, "index.html");
        if (!pathname.startsWith("/api/") && fs.existsSync(indexHtml)) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          fs.createReadStream(indexHtml).pipe(res);
          return;
        }
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendJson(res, 500, { error: message });
    }
  });
}
