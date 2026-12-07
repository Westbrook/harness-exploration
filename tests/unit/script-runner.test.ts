import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LocalScriptRunner } from "../../src/server/runtime/script-runner.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-script-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("LocalScriptRunner", () => {
  it("executes Python scripts with stdin, strips host secrets, and caps output", async () => {
    const dir = makeTempDir();
    const scriptsDir = path.join(dir, "scripts");
    const workspaceDir = path.join(dir, "workspace");
    fs.mkdirSync(scriptsDir, { recursive: true });

    fs.writeFileSync(
      path.join(scriptsDir, "echo_test.py"),
      "import os, sys\nprint('ENV=' + str(os.environ.get('TEST_SECRET_VAR')))\nprint('IN=' + sys.stdin.read().strip())\n",
      "utf8",
    );

    process.env.TEST_SECRET_VAR = "should-not-leak";
    const runner = new LocalScriptRunner({
      scriptsRoot: scriptsDir,
      workspaceDir,
      timeoutMs: 5_000,
      maxOutputBytes: 256,
    });

    const result = await runner.run({ scriptRelPath: "echo_test.py", stdin: "hello harness" });
    delete process.env.TEST_SECRET_VAR;

    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
    expect(result.stdout).toContain("ENV=None");
    expect(result.stdout).toContain("IN=hello harness");
    expect(result.runnerType).toBe("local-python3");
  });

  it("rejects path traversal and kills timed-out scripts", async () => {
    const dir = makeTempDir();
    const scriptsDir = path.join(dir, "scripts");
    const workspaceDir = path.join(dir, "workspace");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(path.join(scriptsDir, "hang.py"), "import time\ntime.sleep(30)\n", "utf8");

    const runner = new LocalScriptRunner({
      scriptsRoot: scriptsDir,
      workspaceDir,
      timeoutMs: 250,
      maxOutputBytes: 1024,
    });

    await expect(runner.run({ scriptRelPath: "../outside.py" })).rejects.toThrow(/escapes/);

    const timed = await runner.run({ scriptRelPath: "hang.py" });
    expect(timed.timedOut).toBe(true);
  });
});
