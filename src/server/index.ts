import path from "node:path";
import { loadConfig } from "./config.js";
import { createHarnessServer } from "./http/router.js";
import { ActiveRunGuard } from "./model/active-run-guard.js";
import { type ModelClient, OllamaModelClient } from "./model/model-client.js";
import { StubModelClient } from "./model/stub-model-client.js";
import { TurnEngine } from "./runtime/turn-engine.js";
import { openDatabase } from "./storage/db.js";
import { loadStarterPrompts, seedGraduatedLadderIfEmpty } from "./storage/seed-loader.js";
import { SnapshotStore } from "./storage/snapshot-store.js";
import { TrajectoryLogger } from "./telemetry/trajectory-logger.js";

function main(): void {
  const config = loadConfig();
  const db = openDatabase(config.dataDir);
  const store = new SnapshotStore(db);
  const seedRoot = path.resolve(process.cwd(), "seed");
  seedGraduatedLadderIfEmpty(store, seedRoot);
  const starterPrompts = loadStarterPrompts(seedRoot);

  const logger = new TrajectoryLogger(config.dataDir);
  const activeRunGuard = new ActiveRunGuard();
  const modelClient: ModelClient =
    config.modelClientMode === "stub"
      ? new StubModelClient()
      : new OllamaModelClient(config.ollamaBaseUrl);

  const turnEngine = new TurnEngine({
    config,
    store,
    logger,
    modelClient,
    activeRunGuard,
  });

  const staticWebDir = path.resolve(process.cwd(), "dist/web");
  const server = createHarnessServer({
    config,
    db,
    store,
    logger,
    modelClient,
    activeRunGuard,
    turnEngine,
    starterPrompts,
    staticWebDir,
  });

  server.listen(config.port, () => {
    console.log(
      JSON.stringify({
        level: "info",
        event: "server_started",
        port: config.port,
        dataDir: config.dataDir,
        modelClientMode: config.modelClientMode,
        modelTag: config.ollamaModel,
      }),
    );
  });

  const shutdown = (): void => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main();
