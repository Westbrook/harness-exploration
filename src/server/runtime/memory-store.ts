import crypto from "node:crypto";
import fs from "node:fs/promises";
import { sha256Text } from "../storage/snapshot-store.js";

export interface MemoryEntry {
  id: string;
  timestamp: string;
  content: string;
}

export interface MemoryStore {
  read(): Promise<{ entries: MemoryEntry[]; rawMarkdown: string }>;
  append(content: string): Promise<{ entryId: string; sha256: string }>;
  replace(entryId: string, content: string): Promise<{ entryId: string; sha256: string }>;
  exportMarkdown(): Promise<string>;
  hash(): Promise<string>;
}

const ENTRY_HEADER_RE = /^<!--\s*entry:([a-zA-Z0-9_-]+)\s+([^\s]+)\s*-->$/;

export function parseDelimitedMemory(raw: string): MemoryEntry[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const entries: MemoryEntry[] = [];
  let current: { id: string; timestamp: string; lines: string[] } | null = null;

  for (const line of lines) {
    const match = ENTRY_HEADER_RE.exec(line.trim());
    if (match) {
      if (current) {
        entries.push({
          id: current.id,
          timestamp: current.timestamp,
          content: current.lines.join("\n").trim(),
        });
      }
      current = { id: match[1], timestamp: match[2], lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else if (line.trim() !== "") {
      current = { id: "initial", timestamp: new Date(0).toISOString(), lines: [line] };
    }
  }

  if (current) {
    entries.push({
      id: current.id,
      timestamp: current.timestamp,
      content: current.lines.join("\n").trim(),
    });
  }

  return entries.filter((e) => e.content !== "");
}

export function serializeDelimitedMemory(entries: MemoryEntry[]): string {
  return entries
    .map((e) => `<!-- entry:${e.id} ${e.timestamp} -->\n${e.content.trim()}`)
    .join("\n\n");
}

export class MarkdownMemoryStore implements MemoryStore {
  readonly #filePath: string;

  constructor(filePath: string) {
    this.#filePath = filePath;
  }

  async exportMarkdown(): Promise<string> {
    try {
      return await fs.readFile(this.#filePath, "utf8");
    } catch {
      return "";
    }
  }

  async read(): Promise<{ entries: MemoryEntry[]; rawMarkdown: string }> {
    const rawMarkdown = await this.exportMarkdown();
    return {
      entries: parseDelimitedMemory(rawMarkdown),
      rawMarkdown,
    };
  }

  async append(content: string): Promise<{ entryId: string; sha256: string }> {
    const { entries } = await this.read();
    const entryId = crypto.randomUUID();
    entries.push({
      id: entryId,
      timestamp: new Date().toISOString(),
      content: content.trim(),
    });
    const next = `${serializeDelimitedMemory(entries)}\n`;
    await fs.writeFile(this.#filePath, next, "utf8");
    return { entryId, sha256: sha256Text(next) };
  }

  async replace(entryId: string, content: string): Promise<{ entryId: string; sha256: string }> {
    const { entries } = await this.read();
    const idx = entries.findIndex((e) => e.id === entryId);
    if (idx === -1) {
      throw new Error(`Memory entry not found: ${entryId}`);
    }
    entries[idx] = {
      id: entryId,
      timestamp: new Date().toISOString(),
      content: content.trim(),
    };
    const next = `${serializeDelimitedMemory(entries)}\n`;
    await fs.writeFile(this.#filePath, next, "utf8");
    return { entryId, sha256: sha256Text(next) };
  }

  async hash(): Promise<string> {
    const raw = await this.exportMarkdown();
    return sha256Text(raw);
  }
}
