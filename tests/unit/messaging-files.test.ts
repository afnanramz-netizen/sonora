import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ALLOWED_FILE_TYPES,
  FILE_ACCEPT,
  cleanFileName,
  extensionOf,
  fileKindFor,
  formatFileSize,
  maxUploadBytes,
  mimeForExtension,
  sniffMatches,
  validateFile,
} from "@/lib/messaging/files";
import { REACTION_EMOJI } from "@/lib/messaging/reactions";

const MB = 1024 * 1024;
const bytes = (...values: number[]) => Uint8Array.from(values);
const text = (value: string) => new TextEncoder().encode(value);
const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261214230000_messaging.sql"), "utf8");

describe("the file allowlist agrees with the database", () => {
  it("lists exactly the types, extensions and kinds that chat_attachment_kind() allows", () => {
    const fn = /create or replace function public\.chat_attachment_kind[\s\S]*?\$\$;/.exec(migration)![0];
    const sql: { mime: string; extensions: string[]; kind: string }[] = [];
    for (const match of fn.matchAll(/when p_mime = '([^']+)' and p_ext (?:= '([a-z0-9]+)'|in \(([^)]*)\)) then '([a-z]+)'/g)) {
      const extensions = match[2] ? [match[2]] : match[3]!.split(",").map((part) => part.trim().replace(/'/g, ""));
      sql.push({ mime: match[1]!, extensions, kind: match[4]! });
    }
    expect(sql.length).toBe(ALLOWED_FILE_TYPES.length);
    for (const type of ALLOWED_FILE_TYPES) {
      const found = sql.find((entry) => entry.mime === type.mime);
      expect(found, type.mime).toBeDefined();
      expect(found!.extensions.sort(), type.mime).toEqual([...type.extensions].sort());
      expect(found!.kind, type.mime).toBe(type.kind);
    }
  });

  it("lists exactly the types the Storage bucket accepts", () => {
    const insert = /insert into storage\.buckets[\s\S]*?'chat-media'[\s\S]*?array\[([\s\S]*?)\]\s*\)/.exec(migration)![1]!;
    const bucket = [...insert.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
    expect(bucket.sort()).toEqual(ALLOWED_FILE_TYPES.map((type) => type.mime).sort());
  });

  it("lists exactly the reactions the database accepts", () => {
    const fn = /create or replace function public\.chat_reaction_allowed[\s\S]*?\$\$;/.exec(migration)![0];
    const inList = /in \(([^)]*)\)/.exec(fn)![1]!;
    const sql = [...inList.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
    expect(sql).toEqual([...REACTION_EMOJI]);
    const check = /check \(emoji in \(([^)]*)\)\)/.exec(migration)![1]!;
    expect([...check.matchAll(/'([^']+)'/g)].map((match) => match[1]!)).toEqual([...REACTION_EMOJI]);
  });

  it("agrees on the limits", () => {
    expect(migration).toContain("char_length(body) <= 4000");
    expect(migration).toContain("size_bytes between 1 and 52428800");
    expect(migration).toContain("file_size_limit");
    expect(migration).toMatch(/'chat-media',\s*'chat-media',\s*false,\s*52428800/);
  });
});

describe("allowed files", () => {
  it("maps every allowed extension to its type and kind, in either case", () => {
    for (const type of ALLOWED_FILE_TYPES) {
      for (const ext of type.extensions) {
        expect(mimeForExtension(ext)).toBe(type.mime);
        expect(mimeForExtension(ext.toUpperCase())).toBe(type.mime);
        expect(fileKindFor(type.mime, ext)).toBe(type.kind);
      }
    }
  });

  it("offers an accept list for the file picker", () => {
    expect(FILE_ACCEPT).toContain(".png");
    expect(FILE_ACCEPT).toContain(".docx");
    expect(FILE_ACCEPT).not.toContain(".exe");
    expect(FILE_ACCEPT).not.toContain(".svg");
  });

  it("refuses programs, scripts, web pages, SVG, archives and macro-capable documents", () => {
    for (const name of ["a.exe", "a.sh", "a.bat", "a.html", "a.htm", "a.svg", "a.js", "a.zip", "a.docm", "a.xlsm", "a.doc", "a.xls", "a.ppt", "a.msi", "a.dmg", "a.php", "a.jar", "a.apk", "noext"]) {
      expect(validateFile(name, 100, 25 * MB).ok, name).toBe(false);
    }
  });

  it("only accepts a type that matches its extension", () => {
    expect(fileKindFor("image/png", "jpg")).toBeNull();
    expect(fileKindFor("text/html", "png")).toBeNull();
    expect(fileKindFor("image/png", "")).toBeNull();
  });
});

describe("validateFile", () => {
  it("accepts a normal picture and reports its type", () => {
    expect(validateFile("Holiday.PNG", 5000, 25 * MB)).toEqual({ ok: true, fileName: "Holiday.PNG", extension: "png", mimeType: "image/png", kind: "image" });
  });
  it("checks size, emptiness and names", () => {
    expect(validateFile("a.png", 0, 25 * MB)).toMatchObject({ ok: false, reason: "empty" });
    expect(validateFile("a.png", 25 * MB + 1, 25 * MB)).toMatchObject({ ok: false, reason: "too_large" });
    expect(validateFile("a.png", 25 * MB, 25 * MB).ok).toBe(true);
    expect(validateFile("..", 10, 25 * MB)).toMatchObject({ ok: false, reason: "name" });
    expect(validateFile("///", 10, 25 * MB)).toMatchObject({ ok: false, reason: "name" });
    expect(validateFile("a.exe", 10, 25 * MB)).toMatchObject({ ok: false, reason: "type" });
    expect(validateFile("a.png", Number.NaN, 25 * MB)).toMatchObject({ ok: false });
  });
  it("is not fooled by a double extension or a trailing control character", () => {
    expect(validateFile("holiday.png.exe", 10, MB).ok).toBe(false);
    expect(validateFile("holiday.exe.png", 10, MB)).toMatchObject({ ok: true, kind: "image" });
    expect(validateFile("holiday.png\u0001", 10, MB)).toMatchObject({ ok: true, fileName: "holiday.png" });
  });
});

describe("file names", () => {
  it("drops folders, control characters and direction overrides, and keeps the end of a long name", () => {
    expect(cleanFileName("..\\..\\evil/\u202Egnp.png\u0001")).toBe("gnp.png");
    expect(cleanFileName("C:\\Users\\me\\a.pdf")).toBe("a.pdf");
    expect(cleanFileName("  spaced name.txt  ")).toBe("spaced name.txt");
    const long = `${"x".repeat(200)}.mp3`;
    expect(cleanFileName(long)).toHaveLength(120);
    expect(cleanFileName(long).endsWith(".mp3")).toBe(true);
  });
  it("finds extensions", () => {
    expect(extensionOf("a.tar.gz")).toBe("gz");
    expect(extensionOf("a.JPEG")).toBe("jpeg");
    expect(extensionOf("a.toolongext")).toBe("");
    expect(extensionOf("noext")).toBe("");
    expect(extensionOf("trailingdot.")).toBe("");
  });
});

describe("limits", () => {
  it("defaults to 25 MB, honours a configured value and never passes the bucket's 50 MB", () => {
    expect(maxUploadBytes(undefined)).toBe(25 * MB);
    expect(maxUploadBytes(10)).toBe(10 * MB);
    expect(maxUploadBytes(1)).toBe(MB);
    expect(maxUploadBytes(50)).toBe(50 * MB);
    expect(maxUploadBytes(500)).toBe(50 * MB);
    expect(maxUploadBytes(0)).toBe(25 * MB);
    expect(maxUploadBytes(-3)).toBe(25 * MB);
    expect(maxUploadBytes(Number.NaN)).toBe(25 * MB);
    expect(maxUploadBytes(7.9)).toBe(7 * MB);
  });
  it("shows sizes people can read", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(900)).toBe("900 B");
    expect(formatFileSize(2048)).toBe("2 KB");
    expect(formatFileSize(1.5 * MB)).toBe("1.5 MB");
    expect(formatFileSize(25 * MB)).toBe("25 MB");
    expect(formatFileSize(-1)).toBe("");
  });
});

describe("looking at a file's first bytes", () => {
  const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);
  const exe = text("MZ\u0090\u0000\u0003\u0000");
  const html = text("<!doctype html><script>alert(1)</script>");

  it("recognises each allowed kind", () => {
    expect(sniffMatches("image/png", png)).toBe(true);
    expect(sniffMatches("image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(sniffMatches("image/gif", text("GIF89a...."))).toBe(true);
    expect(sniffMatches("image/gif", text("GIF87a...."))).toBe(true);
    expect(sniffMatches("image/webp", text("RIFF\u0000\u0000\u0000\u0000WEBPVP8 "))).toBe(true);
    expect(sniffMatches("video/mp4", text("\u0000\u0000\u0000\u0018ftypisom"))).toBe(true);
    expect(sniffMatches("audio/mp4", text("\u0000\u0000\u0000\u0020ftypM4A "))).toBe(true);
    expect(sniffMatches("video/webm", bytes(0x1a, 0x45, 0xdf, 0xa3, 1, 2))).toBe(true);
    expect(sniffMatches("audio/mpeg", text("ID3\u0004"))).toBe(true);
    expect(sniffMatches("audio/mpeg", bytes(0xff, 0xfb, 0x90, 0x64))).toBe(true);
    expect(sniffMatches("audio/wav", text("RIFF\u0000\u0000\u0000\u0000WAVEfmt "))).toBe(true);
    expect(sniffMatches("audio/ogg", text("OggS\u0000\u0002"))).toBe(true);
    expect(sniffMatches("application/pdf", text("%PDF-1.7\n"))).toBe(true);
    expect(sniffMatches("text/plain", text("just some words, ünïcode too\n"))).toBe(true);
    expect(sniffMatches("text/csv", text("a,b,c\n1,2,3\n"))).toBe(true);
    for (const mime of [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ]) {
      expect(sniffMatches(mime, bytes(0x50, 0x4b, 0x03, 0x04, 0))).toBe(true);
    }
  });

  it("refuses a program or a web page dressed up as something else", () => {
    for (const type of ALLOWED_FILE_TYPES.filter((entry) => entry.kind !== "document" || entry.mime === "application/pdf")) {
      expect(sniffMatches(type.mime, exe), `exe as ${type.mime}`).toBe(false);
      expect(sniffMatches(type.mime, html), `html as ${type.mime}`).toBe(false);
    }
    expect(sniffMatches("text/plain", exe)).toBe(false); // has a NUL byte
    expect(sniffMatches("text/csv", bytes(0xff, 0xfe, 0xfd, 0xfc))).toBe(false); // not UTF-8
  });

  it("refuses a picture that is another picture type, an empty file and an unknown type", () => {
    expect(sniffMatches("image/jpeg", png)).toBe(false);
    expect(sniffMatches("image/png", bytes(0xff, 0xd8, 0xff))).toBe(false);
    expect(sniffMatches("image/png", bytes())).toBe(false);
    expect(sniffMatches("text/plain", bytes())).toBe(false);
    expect(sniffMatches("application/x-msdownload", exe)).toBe(false);
    expect(sniffMatches("image/png", bytes(0x89, 0x50))).toBe(false); // cut short
    expect(sniffMatches("audio/mpeg", bytes(0xff))).toBe(false);
  });

  it("accepts text cut in the middle of a multi-byte character", () => {
    const cut = text("héllo wörld").slice(0, 2); // 'h' + first half of 'é'
    expect(sniffMatches("text/plain", cut)).toBe(true);
  });
});
