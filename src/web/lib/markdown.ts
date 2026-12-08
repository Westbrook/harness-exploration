import { html, nothing, type TemplateResult } from "lit";
import { Lexer, type Token, type Tokens } from "marked";

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

export function sanitizeLinkHref(rawHref: string | undefined): string | null {
  if (!rawHref) {
    return null;
  }
  const trimmed = rawHref.trim();
  if (trimmed === "" || trimmed.startsWith("#") || trimmed.startsWith("/")) {
    return trimmed || null;
  }
  try {
    const parsed = new URL(trimmed);
    return SAFE_URL_PROTOCOLS.has(parsed.protocol.toLowerCase()) ? parsed.href : null;
  } catch {
    return null;
  }
}

export function lexMarkdown(source: string): Token[] {
  const lexer = new Lexer({ gfm: true, breaks: true });
  return lexer.lex(source);
}

function renderInlineTokens(
  tokens: Token[] | undefined,
): Array<TemplateResult | string | typeof nothing> {
  if (!tokens || tokens.length === 0) {
    return [];
  }
  return tokens.map((token) => renderInlineToken(token));
}

function renderInlineToken(token: Token): TemplateResult | string | typeof nothing {
  switch (token.type) {
    case "text": {
      const t = token as Tokens.Text;
      return t.tokens ? html`${renderInlineTokens(t.tokens)}` : t.text;
    }
    case "escape":
      return (token as Tokens.Escape).text;
    case "strong":
      return html`<strong>${renderInlineTokens((token as Tokens.Strong).tokens)}</strong>`;
    case "em":
      return html`<em>${renderInlineTokens((token as Tokens.Em).tokens)}</em>`;
    case "del":
      return html`<del>${renderInlineTokens((token as Tokens.Del).tokens)}</del>`;
    case "codespan":
      return html`<code>${(token as Tokens.Codespan).text}</code>`;
    case "br":
      return html`<br />`;
    case "link": {
      const link = token as Tokens.Link;
      const safeHref = sanitizeLinkHref(link.href);
      const label = renderInlineTokens(link.tokens);
      if (!safeHref) {
        return html`${label}`;
      }
      const isExternal = safeHref.startsWith("http://") || safeHref.startsWith("https://");
      return html`<a
        href=${safeHref}
        title=${link.title || nothing}
        target=${isExternal ? "_blank" : nothing}
        rel=${isExternal ? "noopener noreferrer" : nothing}
        >${label}</a
      >`;
    }
    case "image": {
      const img = token as Tokens.Image;
      const safeSrc = sanitizeLinkHref(img.href);
      if (!safeSrc) {
        return img.text || "";
      }
      return html`<img src=${safeSrc} alt=${img.text || ""} title=${img.title || nothing} />`;
    }
    case "html":
      // Never inject raw HTML; render literally as escaped text
      return (token as Tokens.HTML).raw;
    default:
      return "raw" in token && typeof token.raw === "string" ? token.raw : "";
  }
}

function renderBlockToken(token: Token): TemplateResult | string | typeof nothing {
  switch (token.type) {
    case "space":
      return nothing;
    case "heading": {
      const h = token as Tokens.Heading;
      const children = renderInlineTokens(h.tokens);
      switch (h.depth) {
        case 1:
          return html`<h1>${children}</h1>`;
        case 2:
          return html`<h2>${children}</h2>`;
        case 3:
          return html`<h3>${children}</h3>`;
        case 4:
          return html`<h4>${children}</h4>`;
        case 5:
          return html`<h5>${children}</h5>`;
        default:
          return html`<h6>${children}</h6>`;
      }
    }
    case "paragraph":
      return html`<p>${renderInlineTokens((token as Tokens.Paragraph).tokens)}</p>`;
    case "code": {
      const code = token as Tokens.Code;
      return html`
        <div class="code-block">
          ${code.lang ? html`<div class="code-lang">${code.lang}</div>` : nothing}
          <pre><code>${code.text}</code></pre>
        </div>
      `;
    }
    case "blockquote": {
      const bq = token as Tokens.Blockquote;
      return html`<blockquote>${bq.tokens.map((t) => renderBlockToken(t))}</blockquote>`;
    }
    case "list": {
      const list = token as Tokens.List;
      const items = list.items.map((item) => {
        const checkbox = item.task
          ? html`<input type="checkbox" disabled ?checked=${Boolean(item.checked)} aria-label="Task item" /> `
          : nothing;
        return html`<li>${checkbox}${item.tokens.map((t) => renderListItemToken(t))}</li>`;
      });
      if (list.ordered) {
        const start = typeof list.start === "number" && list.start !== 1 ? list.start : nothing;
        return html`<ol start=${start}>${items}</ol>`;
      }
      return html`<ul>${items}</ul>`;
    }
    case "table": {
      const table = token as Tokens.Table;
      return html`
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                ${table.header.map(
                  (cell, idx) =>
                    html`<th style=${table.align[idx] ? `text-align:${table.align[idx]}` : nothing}>
                      ${renderInlineTokens(cell.tokens)}
                    </th>`,
                )}
              </tr>
            </thead>
            <tbody>
              ${table.rows.map(
                (row) => html`
                  <tr>
                    ${row.map(
                      (cell, idx) =>
                        html`<td style=${table.align[idx] ? `text-align:${table.align[idx]}` : nothing}>
                          ${renderInlineTokens(cell.tokens)}
                        </td>`,
                    )}
                  </tr>
                `,
              )}
            </tbody>
          </table>
        </div>
      `;
    }
    case "hr":
      return html`<hr />`;
    case "html":
      // Render raw HTML blocks as escaped text rather than executing/injecting markup
      return html`<p>${(token as Tokens.HTML).raw}</p>`;
    case "text": {
      const t = token as Tokens.Text;
      return t.tokens ? html`<p>${renderInlineTokens(t.tokens)}</p>` : html`<p>${t.text}</p>`;
    }
    default:
      return "raw" in token && typeof token.raw === "string" ? html`<p>${token.raw}</p>` : nothing;
  }
}

function renderListItemToken(token: Token): TemplateResult | string | typeof nothing {
  if (token.type === "text") {
    const t = token as Tokens.Text;
    return t.tokens ? html`${renderInlineTokens(t.tokens)}` : t.text;
  }
  return renderBlockToken(token);
}

/**
 * Parses GFM Markdown with `marked` and renders safe Lit TemplateResults without innerHTML/unsafeHTML.
 */
export function renderMarkdown(source: string): TemplateResult {
  const tokens = lexMarkdown(source);
  return html`${tokens.map((t) => renderBlockToken(t))}`;
}
