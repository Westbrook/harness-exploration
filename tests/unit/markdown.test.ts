import { describe, expect, it } from "vitest";
import { lexMarkdown, sanitizeLinkHref } from "../../src/web/lib/markdown.js";

describe("Markdown lexer & URL sanitization", () => {
  it("parses GFM headings, lists, code blocks, and tables", () => {
    const md = [
      "## Release Summary",
      "",
      "- **Added** SQLite snapshots",
      "- `word_stats.py` helper",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "| Slot | Name |",
      "| --- | --- |",
      "| c1 | system_prompt |",
    ].join("\n");

    const tokens = lexMarkdown(md);
    const types = tokens.map((t) => t.type);
    expect(types).toContain("heading");
    expect(types).toContain("list");
    expect(types).toContain("code");
    expect(types).toContain("table");
  });

  it("allows safe protocols and rejects javascript/data URLs", () => {
    expect(sanitizeLinkHref("https://github.com/google-research/harness2")).toBe(
      "https://github.com/google-research/harness2",
    );
    expect(sanitizeLinkHref("mailto:test@example.com")).toBe("mailto:test@example.com");
    expect(sanitizeLinkHref("#section")).toBe("#section");
    expect(sanitizeLinkHref("javascript:alert(1)")).toBeNull();
    expect(sanitizeLinkHref("data:text/html,<script>alert(1)</script>")).toBeNull();
  });
});
