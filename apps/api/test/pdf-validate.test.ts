// ---- Path: /apps/api/test/pdf-validate.test.ts ----
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AppError } from "../src/lib/errors";
import { assertPageCount, maxPagesFor, validatePdf } from "../src/services/ingest/pdf-validate";

const pdf = (body = "", head = "%PDF-1.4\n", tail = "\n%%EOF\n") =>
  Buffer.from(`${head}1 0 obj\n<< /Type /Catalog >>\nendobj\n${body}${tail}`, "latin1");

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
  return null;
}

describe("validatePdf — magic bytes & structure (S-01, S-03)", () => {
  it("accepts a minimal valid PDF and returns size, sha256 and version", () => {
    const b = pdf();
    const r = validatePdf(b);
    expect(r.bytes).toBe(b.length);
    expect(r.sha256).toBe(createHash("sha256").update(b).digest("hex"));
    expect(r.version).toBe("1.4");
  });

  it("accepts PDF 2.0 and 1.0", () => {
    expect(codeOf(() => validatePdf(pdf("", "%PDF-2.0\n")))).toBeNull();
    expect(codeOf(() => validatePdf(pdf("", "%PDF-1.0\n")))).toBeNull();
  });

  it("rejects an empty file", () => {
    expect(codeOf(() => validatePdf(Buffer.alloc(0)))).toBe("pdf_invalid");
  });

  it("rejects a PNG renamed .pdf", () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
    expect(codeOf(() => validatePdf(png))).toBe("pdf_invalid");
  });

  it("rejects %PDF- that is not at offset 0", () => {
    expect(codeOf(() => validatePdf(pdf("", "0123456789%PDF-1.4\n")))).toBe("pdf_invalid");
  });

  it.each(["%PDF-1.8\n", "%PDF-3.0\n", "%PDF-2.1\n", "%PDF-x.y\n"])("rejects unsupported version header %j", (head) => {
    expect(codeOf(() => validatePdf(pdf("", head)))).toBe("pdf_invalid");
  });

  it("requires %%EOF within the last 2 KB but tolerates trailing junk inside that window", () => {
    expect(codeOf(() => validatePdf(pdf("", "%PDF-1.4\n", "\n")))).toBe("pdf_invalid");
    expect(codeOf(() => validatePdf(pdf("", "%PDF-1.4\n", `\n%%EOF\n${"x".repeat(1000)}`)))).toBeNull();
    expect(codeOf(() => validatePdf(pdf("", "%PDF-1.4\n", `\n%%EOF\n${"x".repeat(3000)}`)))).toBe("pdf_invalid");
  });
});

describe("validatePdf — size (S-02)", () => {
  it("rejects > 20 MB with pdf_too_large", () => {
    expect(codeOf(() => validatePdf(Buffer.alloc(21 * 1024 * 1024)))).toBe("pdf_too_large");
  });
  it("honours a custom maxBytes", () => {
    expect(codeOf(() => validatePdf(pdf("x".repeat(500)), { maxBytes: 100 }))).toBe("pdf_too_large");
  });
});

describe("validatePdf — encryption & active content (S-03)", () => {
  it("rejects encrypted PDFs", () => {
    expect(codeOf(() => validatePdf(pdf("trailer\n<< /Encrypt 5 0 R /Root 1 0 R >>")))).toBe("pdf_encrypted");
  });

  it.each(["/JavaScript", "/JS", "/Launch", "/EmbeddedFile", "/OpenAction"])("rejects %s", (tok) => {
    expect(codeOf(() => validatePdf(pdf(`<< ${tok} (x) >>`)))).toBe("pdf_unsafe");
  });

  it("sees through #XX name obfuscation (/J#61vaScript)", () => {
    expect(codeOf(() => validatePdf(pdf("<< /J#61vaScript (x) >>")))).toBe("pdf_unsafe");
    expect(codeOf(() => validatePdf(pdf("<< /#45ncrypt 5 0 R >>")))).toBe("pdf_encrypted");
  });

  it("does not flag longer names that merely start with a dangerous token", () => {
    expect(codeOf(() => validatePdf(pdf("<< /JSX 1 /Launcher 2 /OpenActions 3 >>")))).toBeNull();
  });
});

describe("page caps (S-02)", () => {
  it("guests: 25 ok, 26 rejected", () => {
    expect(maxPagesFor(true)).toBe(25);
    expect(codeOf(() => assertPageCount(25, true))).toBeNull();
    expect(codeOf(() => assertPageCount(26, true))).toBe("pdf_too_many_pages");
  });
  it("users: 60 ok, 61 rejected", () => {
    expect(maxPagesFor(false)).toBe(60);
    expect(codeOf(() => assertPageCount(60, false))).toBeNull();
    expect(codeOf(() => assertPageCount(61, false))).toBe("pdf_too_many_pages");
  });
});
