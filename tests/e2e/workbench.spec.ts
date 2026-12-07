import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("8-Component Agent Harness Workbench E2E & Accessibility", () => {
  test("CUJ 1 & CUJ 2: runs L4 turn across all 8 components, inspects trace, forks component, and switches runs", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "8-Component Agent Harness Workbench" }),
    ).toBeVisible();
    await expect(page.getByLabel("Active harness snapshot")).toBeVisible();

    // Verify all 8 component cards render
    for (const key of [
      "system_prompt",
      "guardrails",
      "memory",
      "tool_guidance",
      "subagents",
      "skills",
      "scripts",
      "plugins",
    ]) {
      await expect(page.locator(`[data-component-card="${key}"]`)).toBeVisible();
    }

    // Trigger L4 starter prompt
    const promptInput = page.locator("#chat-prompt-input");
    await promptInput.fill("Draft release notes for v0.1 [full-l4]");
    await page.getByRole("button", { name: "Send" }).click();

    // Wait for assistant response in transcript
    await expect(page.locator("en-chat-message").last()).toContainText("Stub response", {
      timeout: 10_000,
    });

    // Verify scripts & skills show offered and invoked entries
    const skillsCard = page.locator('[data-component-card="skills"]');
    await expect(skillsCard).toContainText("release-notes");
    const scriptsCard = page.locator('[data-component-card="scripts"]');
    await expect(scriptsCard).toContainText("word_stats.py");

    // Expand trace on plugins card
    const pluginsCard = page.locator('[data-component-card="plugins"]');
    await pluginsCard.getByRole("button", { name: "Inspect trace" }).click();
    await expect(pluginsCard.getByRole("region", { name: "Plugins turn trace" })).toBeVisible();

    // CUJ 2: Edit guardrails inline and fork + replay prompt
    const guardrailsCard = page.locator('[data-component-card="guardrails"]');
    await guardrailsCard.getByRole("button", { name: "Edit & fork" }).click();
    const editor = guardrailsCard.getByRole("textbox", { name: "Guardrails content" });
    await editor.fill("# Updated Guardrails\nAlways respond concisely.");
    await guardrailsCard.getByRole("button", { name: "Fork snapshot & replay prompt" }).click();

    // Verify forked run appears in run history switcher (at least 2 runs now)
    const runSwitcher = page.getByLabel("Switch historical run");
    await expect(runSwitcher.locator("option")).toHaveCount(2, { timeout: 10_000 });

    // Run axe accessibility check on the live workbench
    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousViolations = axeResults.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(seriousViolations).toEqual([]);
  });
});
