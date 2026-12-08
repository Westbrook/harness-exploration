import { css, html, LitElement } from "lit";
import { renderMarkdown } from "../lib/markdown.js";

/**
 * Reusable Lit component rendering sanitized GFM Markdown styled with En Reve tokens.
 * Safe for both light and dark themes and free of top-level browser globals.
 */
export class HarnessMarkdown extends LitElement {
  static properties = {
    content: { type: String },
  };

  static styles = css`
    :host {
      display: block;
      color: inherit;
      font-family: var(--en-font-body-family, system-ui, sans-serif);
      line-height: 1.5;
      word-break: break-word;
    }

    :host > :first-child {
      margin-top: 0;
    }

    :host > :last-child {
      margin-bottom: 0;
    }

    h1,
    h2,
    h3,
    h4,
    h5,
    h6 {
      margin: 0.75em 0 0.35em;
      line-height: 1.25;
      color: var(--en-color-text);
    }

    h1 {
      font-size: 1.25rem;
    }

    h2 {
      font-size: 1.12rem;
    }

    h3 {
      font-size: 1rem;
    }

    p {
      margin: 0.45em 0;
    }

    ul,
    ol {
      margin: 0.45em 0;
      padding-left: 1.4rem;
    }

    li {
      margin: 0.2em 0;
    }

    a {
      color: var(--en-color-link);
      text-decoration: underline;
    }

    code {
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      font-size: 0.86em;
      padding: 0.1em 0.35em;
      border-radius: 4px;
      background: var(--en-color-surface-subtle);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
    }

    .code-block {
      margin: 0.6em 0;
      border-radius: var(--en-surface-radius, 6px);
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      background: var(--en-color-surface-subtle);
      overflow: hidden;
    }

    .code-lang {
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      font-size: 0.72rem;
      padding: 0.25rem 0.6rem;
      color: var(--en-color-text-muted);
      border-bottom: 1px solid var(--en-surface-border-color, var(--en-color-line));
    }

    pre {
      margin: 0;
      padding: 0.65rem 0.75rem;
      overflow-x: auto;
      font-family: var(--en-font-code-family, ui-monospace, monospace);
      font-size: 0.82rem;
      line-height: 1.45;
    }

    pre code {
      padding: 0;
      border: none;
      background: transparent;
      font-size: inherit;
    }

    blockquote {
      margin: 0.55em 0;
      padding: 0.25rem 0.75rem;
      border-left: 3px solid var(--en-surface-border-color, var(--en-color-line));
      color: var(--en-color-text-muted);
    }

    hr {
      border: none;
      border-top: 1px solid var(--en-surface-border-color, var(--en-color-line));
      margin: 0.75em 0;
    }

    .table-wrap {
      overflow-x: auto;
      margin: 0.6em 0;
    }

    table {
      border-collapse: collapse;
      width: 100%;
      font-size: 0.86rem;
    }

    th,
    td {
      border: 1px solid var(--en-surface-border-color, var(--en-color-line));
      padding: 0.35rem 0.55rem;
      text-align: left;
    }

    th {
      background: var(--en-color-surface-subtle);
      font-weight: 600;
    }
  `;

  content = "";

  override render() {
    return html`${renderMarkdown(this.content)}`;
  }
}

if (!customElements.get("harness-markdown")) {
  customElements.define("harness-markdown", HarnessMarkdown);
}
