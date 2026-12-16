// ---- Path: /packages/shared/src/citations.ts ----

export type ParsedCitation = { page: number; start: number; end: number; raw: string };

const CITATION_SOURCE = String.raw`\[PDF p\. (\d{1,3})\]`;

/** Fresh RegExp per call: a shared /g regex would leak `lastIndex` between callers. */
export function parseCitations(text: string): ParsedCitation[] {
  const re = new RegExp(CITATION_SOURCE, "g");
  const found: ParsedCitation[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const page = Number(m[1]);
    found.push({ page, start: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  return found;
}

/** Citations are only allowed via `source_citation` actions; markers inside speech are stripped. */
export function stripCitationMarkers(text: string): string {
  return text
    .replace(new RegExp(CITATION_SOURCE, "g"), "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
