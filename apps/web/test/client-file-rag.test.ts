// ---- Path: apps/web/test/client-file-rag.test.ts ----
import { CreateLessonFieldsSchema, validateCreateLessonSource } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import {
  MAX_CLIENT_CHUNKS,
  MAX_CLIENT_TEXT_CHARS,
  chunkExtractedPages,
  retrieveLocalChunksFromArray,
} from "../src/lib/files/extract-client";

describe("client file chunking, local TF-IDF RAG & extracted_document schema", () => {
  it("chunks multi-page study text within 800-1200 char targets and enforces caps", () => {
    const para = "Photosynthesis converts light energy into chemical energy inside chloroplasts. ".repeat(18);
    const { text, chunks } = chunkExtractedPages([
      { page: 1, text: para },
      { page: 2, text: "Newton's second law states that force equals mass times acceleration." },
    ]);

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.length).toBeLessThanOrEqual(MAX_CLIENT_CHUNKS);
    expect(text.length).toBeLessThanOrEqual(MAX_CLIENT_TEXT_CHARS);
    expect(chunks[0]!.page).toBe(1);
    expect(chunks.at(-1)!.page).toBe(2);
    expect(chunks.every((c) => c.text.length <= 1200)).toBe(true);
  });

  it("caps extremely large documents at 60 chunks and 50,000 chars", () => {
    const hugePages = Array.from({ length: 30 }, (_, i) => ({
      page: i + 1,
      text: `Section ${i + 1} `.repeat(400),
    }));
    const { text, chunks } = chunkExtractedPages(hugePages);
    expect(chunks.length).toBeLessThanOrEqual(MAX_CLIENT_CHUNKS);
    expect(text.length).toBeLessThanOrEqual(MAX_CLIENT_TEXT_CHARS);
  });

  it("ranks the most relevant cached chunks using TF-IDF keyword retrieval", () => {
    const { chunks } = chunkExtractedPages([
      { page: 1, text: "Mitochondria produce ATP through cellular respiration inside eukaryotic cells." },
      { page: 2, text: "Binary search divides a sorted array in half at every step for logarithmic time." },
      { page: 3, text: "Ohm's law relates voltage, current, and resistance as V equals I times R." },
    ]);

    const hits = retrieveLocalChunksFromArray(chunks, "How does binary search work on a sorted array?", 2);
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.page).toBe(2);
    expect(hits[0]!.text).toContain("Binary search");
  });

  it("validates zero-prompt extracted_document payloads with CreateLessonFieldsSchema", () => {
    const parsed = CreateLessonFieldsSchema.safeParse({
      mode: "exam_prep",
      language: "bn",
      extracted_document: {
        fileName: "optics.pdf",
        pageCount: 1,
        text: "আলোর প্রতিসরণ ও স্নেলের সূত্র।",
        chunks: [{ index: 0, page: 1, text: "আলোর প্রতিসরণ ও স্নেলের সূত্র।" }],
      },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(validateCreateLessonSource(parsed.data, false)).toBeNull();
    }
  });
});
