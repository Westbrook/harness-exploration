import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface ScriptRunRequest {
  scriptRelPath: string;
  args?: string[];
  stdin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  allowlistedEnv?: Record<string, string>;
}

export interface ScriptRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  runnerType: string;
  runnerVersion: string;
}

export interface ScriptRunner {
  run(request: ScriptRunRequest, signal?: AbortSignal): Promise<ScriptRunResult>;
}

const DEFAULT_ENV_ALLOWLIST = ["PATH", "LANG", "LC_ALL", "TMPDIR"] as const;

export class LocalScriptRunner implements ScriptRunner {
  readonly #scriptsRoot: string;
  readonly #workspaceDir: string;
  readonly #defaultTimeoutMs: number;
  readonly #defaultMaxOutputBytes: number;

  constructor(options: {
    scriptsRoot: string;
    workspaceDir: string;
    timeoutMs: number;
    maxOutputBytes: number;
  }) {
    this.#scriptsRoot = path.resolve(options.scriptsRoot);
    this.#workspaceDir = path.resolve(options.workspaceDir);
    this.#defaultTimeoutMs = options.timeoutMs;
    this.#defaultMaxOutputBytes = options.maxOutputBytes;
  }

  async run(request: ScriptRunRequest, signal?: AbortSignal): Promise<ScriptRunResult> {
    const start = Date.now();
    const cleanedRel = request.scriptRelPath.replace(/\\/g, "/").replace(/^scripts\//, "");
    const resolvedScript = path.resolve(this.#scriptsRoot, cleanedRel);
    const relative = path.relative(this.#scriptsRoot, resolvedScript);

    if (relative.startsWith("..") || path.isAbsolute(relative) || !resolvedScript.endsWith(".py")) {
      throw new Error(
        `Script path escapes scripts directory or is not .py: "${request.scriptRelPath}"`,
      );
    }
    if (!fs.existsSync(resolvedScript)) {
      throw new Error(`Script not found: "${request.scriptRelPath}"`);
    }

    fs.mkdirSync(this.#workspaceDir, { recursive: true });

    const env: NodeJS.ProcessEnv = {};
    for (const key of DEFAULT_ENV_ALLOWLIST) {
      if (process.env[key] !== undefined) {
        env[key] = process.env[key];
      }
    }
    if (request.allowlistedEnv) {
      for (const [k, v] of Object.entries(request.allowlistedEnv)) {
        env[k] = v;
      }
    }

    const timeoutMs = request.timeoutMs ?? this.#defaultTimeoutMs;
    const maxBytes = request.maxOutputBytes ?? this.#defaultMaxOutputBytes;

    return await new Promise<ScriptRunResult>((resolve, reject) => {
      const child = spawn("python3", [resolvedScript, ...(request.args ?? [])], {
        cwd: this.#workspaceDir,
        env,
        shell: false,
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
      });

      const killGroup = (): void => {
        if (child.pid !== undefined) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            try {
              child.kill("SIGKILL");
            } catch {
              // Process already exited
            }
          }
        }
      };

      let stdout = "";
      let stderr = "";
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let timedOut = false;

      const appendCapped = (
        chunk: Buffer,
        current: string,
        bytes: number,
      ): { text: string; bytes: number } => {
        if (bytes >= maxBytes) {
          return { text: current, bytes };
        }
        const remaining = maxBytes - bytes;
        const slice = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk;
        const suffix = chunk.byteLength > remaining ? "\n...[output capped]" : "";
        return {
          text: current + slice.toString("utf8") + suffix,
          bytes: bytes + slice.byteLength,
        };
      };

      child.stdout.on("data", (chunk: Buffer) => {
        const res = appendCapped(chunk, stdout, stdoutBytes);
        stdout = res.text;
        stdoutBytes = res.bytes;
      });

      child.stderr.on("data", (chunk: Buffer) => {
        const res = appendCapped(chunk, stderr, stderrBytes);
        stderr = res.text;
        stderrBytes = res.bytes;
      });

      const timer = setTimeout(() => {
        timedOut = true;
        killGroup();
      }, timeoutMs);

      const onAbort = (): void => {
        timedOut = true;
        killGroup();
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      child.on("error", (err) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve({
          stdout,
          stderr,
          exitCode: code,
          timedOut,
          durationMs: Date.now() - start,
          runnerType: "local-python3",
          runnerVersion: "1.0.0",
        });
      });

      if (request.stdin !== undefined) {
        child.stdin.write(request.stdin, "utf8");
      }
      child.stdin.end();
    });
  }
}
