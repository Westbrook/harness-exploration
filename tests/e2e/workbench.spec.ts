import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("8-Component Agent Harness Workbench E2E & Accessibility", () => {
  test("CUJ 1 & CUJ 2: En Reve UI, Learning Guide, Clear & Retry, Fork & Replay, and Light/Dark accessibility", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: "8-Component Agent Harness Workbench" }),
    ).toBeVisible();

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

    // Open Learning Guide drawer, expand Lab 1, and launch L4 directly
    await page.getByRole("button", { name: "Learning Guide" }).click();
    await page.getByRole("button", { name: "Lab 1: Climb the L0 → L4 Seed Ladder" }).click();
    await page.getByRole("button", { name: "Load L4 & Run Prompt" }).click();

    // Wait for assistant response in transcript
    await expect(page.locator("en-chat-message").last()).toContainText("Stub response", {
      timeout: 10_000,
    });

    // Verify skills & scripts show offered and invoked entries
    await expect(page.locator('[data-component-card="skills"]')).toContainText("release-notes");
    await expect(page.locator('[data-component-card="scripts"]')).toContainText("word_stats.py");

    // Test compact Collapse all -> Expand individual card -> Expand all
    await page.getByRole("button", { name: "Collapse all" }).click();
    await expect(page.locator('[data-component-card="plugins"]')).toHaveAttribute(
      "data-collapsed",
      "true",
    );
    await page
      .locator('[data-component-card="plugins"]')
      .getByRole("button", { name: "Expand Plugins" })
      .click();
    await expect(page.locator('[data-component-card="plugins"]')).toHaveAttribute(
      "data-collapsed",
      "false",
    );
    await page.getByRole("button", { name: "Collapse all" }).click();
    await page.getByRole("button", { name: "Expand all" }).click();

    // Expand trace on plugins card
    const pluginsCard = page.locator('[data-component-card="plugins"]');
    await pluginsCard.getByRole("button", { name: "Inspect trace" }).click();
    await expect(pluginsCard.getByRole("region", { name: "Plugins turn trace" })).toBeVisible();

    // CUJ 2: Edit guardrails inline (En Reve en-textarea) and fork + replay prompt
    const guardrailsCard = page.locator('[data-component-card="guardrails"]');
    await guardrailsCard.getByRole("button", { name: "Edit & fork" }).click();
    const editor = guardrailsCard.locator("en-textarea textarea");
    await editor.fill("# Updated Guardrails\nAlways respond concisely.");
    await guardrailsCard.getByRole("button", { name: "Fork snapshot & replay prompt" }).click();

    await expect(page.locator("en-chat-message").last()).toContainText("Stub response", {
      timeout: 10_000,
    });

    // Test Clear & Retry creates a clean run, then send a Markdown prompt with Preview toggle
    await page.getByRole("button", { name: "Clear & Retry" }).click();
    await expect(page.getByText("Send a prompt or pick a starter prompt below")).toBeVisible({
      timeout: 5_000,
    });

    const promptTextarea = page.locator("#chat-prompt-input textarea");
    await promptTextarea.fill("## Markdown Prompt\n\nCheck **bold** and `inline_code`.");
    await page.getByRole("button", { name: "Preview Markdown" }).click();
    await expect(
      page.getByRole("region", { name: "Markdown prompt preview" }).locator("h2"),
    ).toHaveText("Markdown Prompt");
    await page.getByRole("button", { name: "Send" }).click();

    await expect(page.locator("en-chat-message").first().locator("harness-markdown h2")).toHaveText(
      "Markdown Prompt",
      { timeout: 10_000 },
    );
    await expect(
      page.locator("en-chat-message").first().locator("harness-markdown code"),
    ).toHaveText("inline_code");
    await expect(
      page.locator("en-chat-message").last().locator("harness-markdown strong").first(),
    ).toHaveText("Stub response");

    // Verify non-visible en-switch label and icon-only en-button prefix icon + accessible label
    await expect(page.getByRole("switch", { name: "Enable Plugins" })).toBeVisible();
    await expect(pluginsCard.getByRole("button", { name: "Collapse Plugins" })).toBeVisible();
    const caretBox = await pluginsCard.locator('en-icon[slot="prefix"]').boundingBox();
    expect(caretBox).not.toBeNull();
    expect(caretBox?.width ?? 0).toBeGreaterThan(4);
    expect(caretBox?.height ?? 0).toBeGreaterThan(4);

    // Verify root document does not scroll past the viewport (no blank second page)
    const docOverflow = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(docOverflow).toBeLessThanOrEqual(1);

    // Verify Light mode WCAG 2.1 A/AA accessibility
    await page.evaluate(() => {
      document.documentElement.dataset.enTheme = "light";
      document.documentElement.style.colorScheme = "light";
    });
    const lightAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      lightAxe.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
    ).toEqual([]);

    // Verify Dark mode delivery (background is dark and passes WCAG 2.1 A/AA)
    await page.evaluate(() => {
      document.documentElement.dataset.enTheme = "dark";
      document.documentElement.style.colorScheme = "dark";
    });
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).not.toBe("rgb(255, 255, 255)");
    expect(darkBg).not.toBe("rgb(243, 244, 246)");

    const darkAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      darkAxe.violations.filter((v) => v.impact === "critical" || v.impact === "serious"),
    ).toEqual([]);
  });
});
