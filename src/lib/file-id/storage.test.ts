/* eslint-disable no-bitwise */

import { describe, expect, it } from "vitest";

import { extractLegacyMediaId, getSendableMediaIds, isLegacyMediaId, matchesStoredMediaId } from "./storage";

function encode(data: Uint8Array): string {
  const packed: number[] = [];
  for (let i = 0; i < data.length;) {
    if (data[i] !== 0) {
      packed.push(data[i]!);
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < data.length && data[end] === 0 && end - i < 255) end += 1;
    packed.push(0, end - i);
    i = end;
  }
  return btoa(String.fromCharCode(...packed))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/[=]+$/g, "");
}

function tlString(bytes: Uint8Array): Uint8Array {
  if (bytes.length > 253) {
    const out = [254, bytes.length & 255, (bytes.length >> 8) & 255, (bytes.length >> 16) & 255, ...bytes];
    while (out.length % 4 !== 0) out.push(0);
    return new Uint8Array(out);
  }
  const out = [bytes.length, ...bytes];
  while (out.length % 4 !== 0) out.push(0);
  return new Uint8Array(out);
}

const FLAG_REF = 1 << 25;
const FLAG_WEB = 1 << 24;

function build(opts: {
  typeId: number;
  dcId?: number;
  id?: bigint;
  accessHash?: bigint;
  version: number;
  subVersion?: number;
  fileReference?: Uint8Array;
  webUrl?: string;
  tail?: Uint8Array;
}): string {
  const parts: Uint8Array[] = [];
  const head = new Uint8Array(8);
  new DataView(head.buffer).setUint32(0, opts.typeId, true);
  new DataView(head.buffer).setUint32(4, opts.dcId ?? 2, true);
  parts.push(head);
  if (opts.fileReference) parts.push(tlString(opts.fileReference));
  if (opts.webUrl !== undefined) {
    parts.push(tlString(new TextEncoder().encode(opts.webUrl)));
    const hash = new Uint8Array(8);
    new DataView(hash.buffer).setBigInt64(0, opts.accessHash ?? 7n, true);
    parts.push(hash);
  } else {
    const ids = new Uint8Array(16);
    new DataView(ids.buffer).setBigInt64(0, opts.id ?? 9007199254740995n, true);
    new DataView(ids.buffer).setBigInt64(8, opts.accessHash ?? 11n, true);
    parts.push(ids);
  }
  if (opts.tail) parts.push(opts.tail);
  const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    body.set(p, off);
    off += p.length;
  }
  const suffix = opts.version === 4 ? [opts.subVersion ?? 1, 4] : [opts.version];
  return encode(new Uint8Array([...body, ...suffix]));
}

describe("Telegram media ID extraction", () => {
  it.each([
    ["current document ID", build({ typeId: 5, version: 2, id: 9007199254740995n }), 9007199254740995n],
    [
      "legacy version 4 ID above Number.MAX_SAFE_INTEGER",
      build({ typeId: 5, version: 4, subVersion: 3, id: 1234567890123456789n }),
      1234567890123456789n,
    ],
    [
      "document with a file reference",
      build({ typeId: 5 | FLAG_REF, version: 4, fileReference: new TextEncoder().encode("ref-bytes"), id: 42n }),
      42n,
    ],
    [
      "animation with a 300-byte file reference",
      build({ typeId: 10 | FLAG_REF, version: 4, fileReference: new Uint8Array(300).fill(7), id: 999n }),
      999n,
    ],
    [
      "photo with a file reference and photo-size tail",
      build({
        typeId: 2 | FLAG_REF,
        version: 4,
        fileReference: new Uint8Array([1, 2, 3]),
        id: 555n,
        tail: (() => {
          const tail = new Uint8Array(24);
          new DataView(tail.buffer).setBigInt64(0, 9n, true);
          new DataView(tail.buffer).setUint32(8, 1, true);
          new DataView(tail.buffer).setUint32(12, 5, true);
          tail.set([65, 0, 0, 0], 16);
          new DataView(tail.buffer).setInt32(20, 3, true);
          return tail;
        })(),
      }),
      555n,
    ],
    [
      "legacy version 2 photo",
      build({
        typeId: 2,
        version: 2,
        id: 77n,
        tail: (() => {
          const tail = new Uint8Array(20);
          new DataView(tail.buffer).setBigInt64(0, 9n, true);
          new DataView(tail.buffer).setBigInt64(8, 10n, true);
          new DataView(tail.buffer).setInt32(16, 3, true);
          return tail;
        })(),
      }),
      77n,
    ],
    ["web-location ID", build({ typeId: 5 | FLAG_WEB, version: 4, webUrl: "https://example.test/x" }), 0n],
  ])("extracts the numeric ID from %s", (_name, fileId, expected) => {
    expect(extractLegacyMediaId(fileId)).toBe(expected);
  });

  it("rejects invalid or malformed IDs", () => {
    for (const bad of ["", "!!!", "AA"]) expect(() => extractLegacyMediaId(bad)).toThrow();
  });
});

describe("Telegram media ID storage compatibility", () => {
  const telegramFileId = "AgACAgQAAxkBAAIBY2VydGlmaWVkLWZpbGUtaWQ";

  it("distinguishes legacy numeric parser IDs from opaque Telegram file IDs", () => {
    expect(isLegacyMediaId("9007199254740995")).toBe(true);
    expect(isLegacyMediaId(telegramFileId)).toBe(false);
  });

  it("never returns legacy numeric IDs as Telegram-sendable media", () => {
    expect(getSendableMediaIds(["9007199254740995", telegramFileId])).toEqual([telegramFileId]);
  });

  it("matches newly stored media by its complete Telegram file_id", () => {
    expect(matchesStoredMediaId(telegramFileId, telegramFileId, null)).toBe(true);
    expect(matchesStoredMediaId("another-file-id", telegramFileId, null)).toBe(false);
  });

  it("continues matching old numeric records for existing group media reactions", () => {
    expect(matchesStoredMediaId("9007199254740995", telegramFileId, "9007199254740995")).toBe(true);
    expect(matchesStoredMediaId("123", telegramFileId, "9007199254740995")).toBe(false);
  });
});
