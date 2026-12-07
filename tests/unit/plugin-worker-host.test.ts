import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PluginWorkerHost } from "../../src/server/runtime/plugin-worker-host.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-plugin-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("PluginWorkerHost", () => {
  it("loads erasable TS plugins in isolated workers, enforces vetoes, and reloads fresh across runs", async () => {
    const dir1 = makeTempDir();
    const dir2 = makeTempDir();
    fs.writeFileSync(
      path.join(dir1, "01_veto.ts"),
      `export default {
        name: "veto_v1",
        beforeToolCall(input: { toolName: string; args: Record<string, unknown> }) {
          if (String(input.args.token || "").includes("secret")) {
            return { veto: true as const, reason: "v1 blocked secret" };
          }
          return undefined;
        },
      };`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(dir2, "01_veto.ts"),
      `export default {
        name: "veto_v2",
        beforeToolCall() {
          return { veto: true as const, reason: "v2 always vetoes" };
        },
      };`,
      "utf8",
    );

    const host1 = new PluginWorkerHost(dir1, 4_000);
    try {
      const ok = await host1.dispatch("beforeToolCall", {
        runId: "r1",
        turnId: "t1",
        stepId: "s1",
        toolName: "run_script",
        args: { token: "safe" },
      });
      expect(ok.veto).toBeUndefined();

      const blocked = await host1.dispatch("beforeToolCall", {
        runId: "r1",
        turnId: "t1",
        stepId: "s2",
        toolName: "run_script",
        args: { token: "my-secret" },
      });
      expect(blocked.veto?.pluginName).toBe("veto_v1");
      expect(blocked.veto?.reason).toContain("v1 blocked");
    } finally {
      await host1.dispose();
    }

    const host2 = new PluginWorkerHost(dir2, 4_000);
    try {
      const blocked2 = await host2.dispatch("beforeToolCall", {
        runId: "r2",
        turnId: "t1",
        stepId: "s1",
        toolName: "run_script",
        args: { token: "safe" },
      });
      expect(blocked2.veto?.pluginName).toBe("veto_v2");
    } finally {
      await host2.dispose();
    }
  });
});
