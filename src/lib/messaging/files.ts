/**
 * Which files can be shared in chat, and how they are checked.
 *
 * ONE allowlist. migration 11 carries the same list in chat_attachment_kind() and
 * in the "chat-media" bucket's allowed types; a test compares them. Nothing that
 * can run as a program or script is on it: no executables, installers, scripts,
 * web pages, SVG (it can carry script), archives, or old binary Office files and
 * macro-enabled ones (which can carry macros).
 *
 * Three layers check a file, none of them trusting the browser:
 *   1. the database approves the upload (type, extension, size, rate, membership);
 *   2. Storage itself enforces the size and the type list;
 *   3. the app's server reads the file's first bytes and checks they really are
 *      the kind of file that was declared (sniffMatches below).
 */
import { FILE_DEFAULT_MAX_MB, FILE_HARD_MAX_BYTES } from "./limits";

export type FileKind = "image" | "video" | "audio" | "document";

interface AllowedType {
  readonly mime: string;
  readonly extensions: readonly string[];
  readonly kind: FileKind;
}

export const ALLOWED_FILE_TYPES: readonly AllowedType[] = [
  { mime: "image/jpeg", extensions: ["jpg", "jpeg"], kind: "image" },
  { mime: "image/png", extensions: ["png"], kind: "image" },
  { mime: "image/webp", extensions: ["webp"], kind: "image" },
  { mime: "image/gif", extensions: ["gif"], kind: "image" },
  { mime: "video/mp4", extensions: ["mp4", "m4v"], kind: "video" },
  { mime: "video/webm", extensions: ["webm"], kind: "video" },
  { mime: "audio/mpeg", extensions: ["mp3"], kind: "audio" },
  { mime: "audio/mp4", extensions: ["m4a"], kind: "audio" },
  { mime: "audio/wav", extensions: ["wav"], kind: "audio" },
  { mime: "audio/ogg", extensions: ["ogg", "oga"], kind: "audio" },
  { mime: "application/pdf", extensions: ["pdf"], kind: "document" },
  { mime: "text/plain", extensions: ["txt"], kind: "document" },
  { mime: "text/csv", extensions: ["csv"], kind: "document" },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: ["docx"], kind: "document" },
  { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extensions: ["xlsx"], kind: "document" },
  { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extensions: ["pptx"], kind: "document" },
];

/** The file types for an "accept" attribute on a file picker. */
export const FILE_ACCEPT = ALLOWED_FILE_TYPES.flatMap((type) => type.extensions.map((ext) => `.${ext}`)).join(",");

/** The extension (lower-case, 1 to 5 letters or digits), or "" when there is none. */
export function extensionOf(fileName: string): string {
  const match = /\.([A-Za-z0-9]{1,5})$/.exec(fileName);
  return match ? match[1]!.toLowerCase() : "";
}

/** The kind of file for a type + extension pair, or null when it is not allowed. */
export function fileKindFor(mime: string, extension: string): FileKind | null {
  const type = ALLOWED_FILE_TYPES.find((entry) => entry.mime === mime.toLowerCase());
  return type && type.extensions.includes(extension.toLowerCase()) ? type.kind : null;
}

/** The type SONORA uses for an extension. The browser's own guess is never used. */
export function mimeForExtension(extension: string): string | null {
  const ext = extension.toLowerCase();
  return ALLOWED_FILE_TYPES.find((entry) => entry.extensions.includes(ext))?.mime ?? null;
}

/**
 * The name people will see: no folders, no control or direction-override
 * characters, at most 120 characters (the end is kept, so the extension stays).
 * The database does the same when it approves the upload.
 */
export function cleanFileName(name: string): string {
  const base = name.replace(/^.*[/\\]/, "");
  const cleaned = base.replace(/[\u0001-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, "").trim();
  return cleaned.length > 120 ? cleaned.slice(-120) : cleaned;
}

/** The size limit in bytes for CHAT_MAX_UPLOAD_MB: its default, or lower/higher up to the bucket's ceiling. */
export function maxUploadBytes(megabytes: number | undefined): number {
  const mb = megabytes === undefined || !Number.isFinite(megabytes) || megabytes < 1 ? FILE_DEFAULT_MAX_MB : Math.floor(megabytes);
  return Math.min(mb * 1024 * 1024, FILE_HARD_MAX_BYTES);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export type FileRefusal = "empty" | "too_large" | "type" | "name";

export interface FileOk {
  readonly ok: true;
  readonly fileName: string;
  readonly extension: string;
  readonly mimeType: string;
  readonly kind: FileKind;
}
export interface FileNotOk {
  readonly ok: false;
  readonly reason: FileRefusal;
  readonly message: string;
}

/**
 * Checks a file before anything is uploaded (the browser and the server both call
 * it; the database and Storage repeat the checks that matter).
 */
export function validateFile(name: string, size: number, maxBytes: number): FileOk | FileNotOk {
  const fileName = cleanFileName(name);
  if (fileName === "" || fileName === "." || fileName === "..") {
    return { ok: false, reason: "name", message: "That file has no usable name." };
  }
  if (!Number.isFinite(size) || size < 1) {
    return { ok: false, reason: "empty", message: "That file is empty." };
  }
  if (size > maxBytes) {
    return { ok: false, reason: "too_large", message: `That file is too large. The limit is ${formatFileSize(maxBytes)}.` };
  }
  const extension = extensionOf(fileName);
  const mimeType = extension ? mimeForExtension(extension) : null;
  const kind = mimeType ? fileKindFor(mimeType, extension) : null;
  if (!mimeType || !kind) {
    return {
      ok: false,
      reason: "type",
      message: "That kind of file can't be shared. Pictures, video, audio, PDF, text, CSV and Word, Excel and PowerPoint files (.docx, .xlsx, .pptx) can.",
    };
  }
  return { ok: true, fileName, extension, mimeType, kind };
}

// ---------------------------------------------------------------------------
// Looking at a file's first bytes
// ---------------------------------------------------------------------------
const ascii = (bytes: Uint8Array, start: number, text: string): boolean => {
  if (bytes.length < start + text.length) return false;
  for (let i = 0; i < text.length; i += 1) if (bytes[start + i] !== text.charCodeAt(i)) return false;
  return true;
};
const at = (bytes: Uint8Array, start: number, values: readonly number[]): boolean =>
  bytes.length >= start + values.length && values.every((value, i) => bytes[start + i] === value);

/** A text file: no NUL bytes and valid UTF-8 (a cut-off last character is fine). */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * True when the first bytes of a file are what the declared type promises. A
 * picture called "photo.png" that starts like a program (or like text) is refused.
 * Office files are ZIP containers, so the check can only say "a ZIP", which is as
 * far as the first bytes go; the type and extension rules above do the rest.
 */
export function sniffMatches(mime: string, bytes: Uint8Array): boolean {
  switch (mime.toLowerCase()) {
    case "image/jpeg":
      return at(bytes, 0, [0xff, 0xd8, 0xff]);
    case "image/png":
      return at(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif":
      return ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a");
    case "image/webp":
      return ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP");
    case "video/mp4":
    case "audio/mp4":
      return ascii(bytes, 4, "ftyp");
    case "video/webm":
      return at(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3]);
    case "audio/mpeg":
      return ascii(bytes, 0, "ID3") || (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0);
    case "audio/wav":
      return ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE");
    case "audio/ogg":
      return ascii(bytes, 0, "OggS");
    case "application/pdf":
      return ascii(bytes, 0, "%PDF-");
    case "text/plain":
    case "text/csv":
      return looksLikeText(bytes);
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      return at(bytes, 0, [0x50, 0x4b, 0x03, 0x04]);
    default:
      return false;
  }
}

/** How many leading bytes the server needs to read to run sniffMatches. */
export const SNIFF_BYTES = 4096;
