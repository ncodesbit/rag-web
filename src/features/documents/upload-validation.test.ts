import { describe, expect, it } from "vitest";
import { ACCEPT_ATTRIBUTE, validateUploadFile } from "./upload-validation";

const MAX = 20 * 1024 * 1024;
const file = (name: string, type = "", size = 100) => ({ name, type, size });

describe("validateUploadFile", () => {
  it.each([
    "notes.txt",
    "README.md",
    "guide.markdown",
    "paper.pdf",
    "page.html",
    "page.htm",
    "SHOUT.MD",
  ])("accepts %s by extension", (name) => {
    expect(validateUploadFile(file(name), MAX)).toEqual({ ok: true });
  });

  it("accepts a known content type when the extension is missing or unknown", () => {
    expect(validateUploadFile(file("export", "application/pdf"), MAX).ok).toBe(true);
    expect(validateUploadFile(file("notes.text", "text/plain; charset=utf-8"), MAX).ok).toBe(true);
  });

  it("rejects other types with a helpful message", () => {
    const result = validateUploadFile(file("data.json", "application/json"), MAX);
    expect(result).toEqual({
      ok: false,
      reason: "unsupported_type",
      message: expect.stringContaining("TXT, Markdown, PDF or HTML"),
    });
    expect(validateUploadFile(file(".md"), MAX).ok).toBe(false); // dotfile, no extension
  });

  it("enforces the size limit inclusively", () => {
    expect(validateUploadFile(file("a.md", "", MAX), MAX).ok).toBe(true);
    expect(validateUploadFile(file("a.md", "", MAX + 1), MAX)).toEqual({
      ok: false,
      reason: "too_large",
      message: "File is larger than the 20 MiB limit.",
    });
    expect(validateUploadFile(file("a.md", "", 3 * 1024 * 1024), 1024 * 1024).ok).toBe(false);
  });

  it("builds the input accept attribute from the same allow-list", () => {
    expect(ACCEPT_ATTRIBUTE.split(",")).toEqual(
      expect.arrayContaining([".md", ".pdf", "text/html"]),
    );
  });
});
