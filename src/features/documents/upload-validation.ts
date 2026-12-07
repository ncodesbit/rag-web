import { ACCEPTED_CONTENT_TYPES, ACCEPTED_EXTENSIONS } from "@/lib/api/schemas";
import { formatBytes } from "@/lib/format";

export type UploadRejection = "unsupported_type" | "too_large";

export type FileValidation = { ok: true } | { ok: false; reason: UploadRejection; message: string };

/** Value for `<input type="file" accept>`. */
export const ACCEPT_ATTRIBUTE = [...ACCEPTED_EXTENSIONS, ...ACCEPTED_CONTENT_TYPES].join(",");

export const ACCEPTED_TYPES_LABEL = "TXT, Markdown, PDF or HTML";

function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot <= 0 ? "" : filename.slice(dot).toLowerCase();
}

function baseContentType(type: string): string {
  return type.split(";")[0]?.trim().toLowerCase() ?? "";
}

/**
 * Client-side pre-check that mirrors rag-service's upload rules, so obviously invalid
 * files are rejected before any bytes are sent. The server still validates.
 * A file is accepted when its extension or its content type is on the allow-list.
 */
export function validateUploadFile(
  file: Pick<File, "name" | "type" | "size">,
  maxBytes: number,
): FileValidation {
  const extension = extensionOf(file.name);
  const contentType = baseContentType(file.type);
  const knownExtension = (ACCEPTED_EXTENSIONS as readonly string[]).includes(extension);
  const knownType = (ACCEPTED_CONTENT_TYPES as readonly string[]).includes(contentType);

  if (!knownExtension && !knownType) {
    return {
      ok: false,
      reason: "unsupported_type",
      message: `Unsupported file type. Upload ${ACCEPTED_TYPES_LABEL} files.`,
    };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      reason: "too_large",
      message: `File is larger than the ${formatBytes(maxBytes)} limit.`,
    };
  }
  return { ok: true };
}
