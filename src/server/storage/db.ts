import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIGRATIONS: ReadonlyArray<{ version: number; filename: string }> = [
  { version: 1, filename: "001_initial.sql" },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function resolveMigrationPath(filename: string): string {
  const localPath = path.join(__dirname, "migrations", filename);
  if (fs.existsSync(localPath)) {
    return localPath;
  }
  const sourceFallback = path.resolve(process.cwd(), "src/server/storage/migrations", filename);
  if (fs.existsSync(sourceFallback)) {
    return sourceFallback;
  }
  throw new Error(`Migration file not found: ${filename}`);
}

export function openDatabase(dataDir: string): Database.Database {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "harness.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");

  const currentVersion = Number(db.pragma("user_version", { simple: true }));
  if (currentVersion > LATEST_SCHEMA_VERSION) {
    db.close();
    throw new Error(
      `Database schema version ${currentVersion} is newer than supported version ${LATEST_SCHEMA_VERSION}. Refusing to start.`,
    );
  }

  for (const migration of MIGRATIONS) {
    if (migration.version > currentVersion) {
      const sql = fs.readFileSync(resolveMigrationPath(migration.filename), "utf8");
      const apply = db.transaction(() => {
        db.exec(sql);
        db.pragma(`user_version = ${migration.version}`);
      });
      apply();
    }
  }

  return db;
}

export function checkDatabaseWritable(db: Database.Database): boolean {
  try {
    db.pragma("quick_check");
    return true;
  } catch {
    return false;
  }
}
