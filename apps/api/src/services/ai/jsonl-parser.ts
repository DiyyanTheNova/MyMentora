// ---- Path: /apps/api/src/services/ai/jsonl-parser.ts ----

export interface JsonlParseError {
  raw: string;
  reason: string;
}

/**
 * §4.4 incremental JSONL parser:
 * - Reassembles JSON objects split across arbitrary network chunks via brace & quote counting.
 * - Strips accidental markdown code fences (```json / ```), `<think>...</think>` blocks,
 *   and trailing unmatched closing braces or commas between JSONL lines.
 */
export class JsonlParser {
  private buffer = "";
  private inThink = false;

  push(chunk: string): { items: unknown[]; errors: JsonlParseError[] } {
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): { items: unknown[]; errors: JsonlParseError[] } {
    return this.drain(true);
  }

  private drain(final: boolean): { items: unknown[]; errors: JsonlParseError[] } {
    const items: unknown[] = [];
    const errors: JsonlParseError[] = [];

    while (this.buffer.length > 0) {
      this.buffer = this.buffer.replace(/^[\s,\]]+/, "");
      if (this.buffer.length === 0) break;

      if (this.buffer.startsWith("```")) {
        const nl = this.buffer.indexOf("\n");
        if (nl === -1) {
          if (final) this.buffer = "";
          break;
        }
        this.buffer = this.buffer.slice(nl + 1);
        continue;
      }

      if (this.inThink) {
        const endMatch = /<\/think>/i.exec(this.buffer);
        if (!endMatch) {
          if (final) this.buffer = "";
          break;
        }
        this.buffer = this.buffer.slice(endMatch.index + endMatch[0].length);
        this.inThink = false;
        continue;
      }

      if (this.buffer.toLowerCase().startsWith("<think>")) {
        this.inThink = true;
        this.buffer = this.buffer.slice(7);
        continue;
      }

      const objStart = this.buffer.indexOf("{");
      if (objStart === -1) {
        if (final) {
          const leftover = this.buffer.replace(/[`}\]\s]+/g, "").trim();
          if (leftover.length > 0) {
            errors.push({ raw: this.buffer.trim().slice(0, 200), reason: "non_json_trailing_text" });
          }
          this.buffer = "";
        } else if (this.buffer.includes("\n")) {
          const lastNl = this.buffer.lastIndexOf("\n");
          const discarded = this.buffer.slice(0, lastNl).trim();
          const meaningful = discarded.replace(/[`}\]\s]+/g, "");
          if (meaningful.length > 0) {
            errors.push({ raw: discarded.slice(0, 200), reason: "non_json_line" });
          }
          this.buffer = this.buffer.slice(lastNl + 1);
        }
        break;
      }

      if (objStart > 0) {
        const prefix = this.buffer.slice(0, objStart).trim();
        const meaningful = prefix.replace(/[`[\]}\s,]+/g, "");
        if (meaningful.length > 0) {
          errors.push({ raw: prefix.slice(0, 200), reason: "unexpected_prefix_before_json" });
        }
        this.buffer = this.buffer.slice(objStart);
      }

      let depth = 0;
      let inString = false;
      let escaped = false;
      let endIdx = -1;

      for (let i = 0; i < this.buffer.length; i += 1) {
        const ch = this.buffer[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === "\\") {
          if (inString) escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === "{") depth += 1;
          else if (ch === "}") {
            depth -= 1;
            if (depth === 0) {
              endIdx = i;
              break;
            }
          }
        }
      }

      if (endIdx === -1) {
        if (final) {
          errors.push({ raw: this.buffer.slice(0, 200), reason: "unterminated_json_object" });
          this.buffer = "";
        }
        break;
      }

      const candidate = this.buffer.slice(0, endIdx + 1);
      this.buffer = this.buffer.slice(endIdx + 1);

      try {
        items.push(JSON.parse(candidate));
      } catch (err) {
        errors.push({
          raw: candidate.slice(0, 200),
          reason: err instanceof Error ? err.message : "json_parse_error",
        });
      }
    }

    return { items, errors };
  }
}
