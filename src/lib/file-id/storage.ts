/* eslint-disable no-bitwise */

/**
 * The only file_id detail the bot needs is the old numeric Telegram media ID,
 * so legacy numeric records stored in D1 can still be matched and managed.
 * Everything after that ID (access hash, photo sizes) is never read.
 * Never send a numeric ID extracted here to Telegram as a file_id.
 */

const TYPE_ID_FILE_REFERENCE_FLAG = 1 << 25;
const TYPE_ID_WEB_LOCATION_FLAG = 1 << 24;

function base64urlDecode(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

function rleDecode(binary: Uint8Array): Uint8Array {
  const output: number[] = [];
  let last: number | null = null;

  for (const cur of binary) {
    if (last === 0) {
      for (let i = 0; i < cur; i++) output.push(0);
      last = null;
    } else {
      if (last !== null) output.push(last);
      last = cur;
    }
  }

  if (last !== null) output.push(last);
  return Uint8Array.from(output);
}

class Reader {
  private pos = 0;

  constructor(private readonly buffer: Uint8Array) {}

  private view(): DataView {
    return new DataView(this.buffer.buffer, this.buffer.byteOffset, this.buffer.byteLength);
  }

  private take(bytes: number): number {
    if (this.pos + bytes > this.buffer.length) throw new RangeError("Unexpected end of Telegram file_id");
    const start = this.pos;
    this.pos += bytes;
    return start;
  }

  readUInt32LE(): number {
    return this.view().getUint32(this.take(4), true);
  }

  readBigInt64LE(): bigint {
    return this.view().getBigInt64(this.take(8), true);
  }

  skip(bytes: number): void {
    this.take(bytes);
  }

  readBytes(bytes: number): Uint8Array {
    return this.buffer.subarray(this.take(bytes), this.pos);
  }

  // Skip a TL-serialized string (file reference or web-location URL), including its padding.
  skipTlString(): void {
    const length = this.readBytes(1)[0]!;
    if (length > 254) throw new Error("length too big for a single field");
    let size: number;
    let fill: number;

    if (length === 254) {
      const bytes = this.readBytes(3);
      size = bytes[0]! + bytes[1]! * 256 + bytes[2]! * 65536;
      fill = ((-size % 4) + 4) % 4;
    } else {
      size = length;
      fill = ((-(length + 1) % 4) + 4) % 4;
    }

    this.skip(size + fill);
  }
}

/** Extract the 64-bit numeric media ID from an opaque Telegram file_id. Throws on malformed input. */
export function extractLegacyMediaId(raw: string): bigint {
  const decoded = rleDecode(base64urlDecode(raw));
  if (decoded.length === 0) throw new RangeError("Empty Telegram file_id");

  // The last byte is the version; version 4 carries one more trailing sub-version byte.
  const version = decoded.at(-1) ?? 0;
  let data = decoded.subarray(0, decoded.length - 1);
  if (version === 4) data = data.subarray(0, data.length - 1);

  const reader = new Reader(data);
  const rawTypeId = reader.readUInt32LE();
  const hasReference = (rawTypeId & TYPE_ID_FILE_REFERENCE_FLAG) !== 0;
  const hasWebLocation = (rawTypeId & TYPE_ID_WEB_LOCATION_FLAG) !== 0;
  reader.readUInt32LE(); // dcId, not needed for matching stored records.

  if (hasReference) reader.skipTlString();

  if (hasWebLocation) {
    // Web-location file IDs carry a URL and access hash instead of a numeric ID.
    reader.skipTlString();
    reader.readBigInt64LE();
    return 0n;
  }

  return reader.readBigInt64LE();
}

/**
 * Before the storage fix, media handlers stored the parser's numeric Telegram
 * file identifier instead of the opaque file_id accepted by Bot API methods.
 * Keep recognizing those values for voting/removal, but never send them to Telegram.
 */
export function isLegacyMediaId(value: string): boolean {
  return /^\d+$/.test(value);
}

export function getSendableMediaIds(values: readonly string[]): string[] {
  return values.filter((value) => value.length > 0 && !isLegacyMediaId(value));
}

export function getLegacyMediaId(fileId: string): string | null {
  try {
    return extractLegacyMediaId(fileId).toString();
  } catch {
    return null;
  }
}

export function matchesStoredMediaId(storedId: string, fileId: string, legacyId: string | null): boolean {
  return storedId === fileId || (legacyId !== null && isLegacyMediaId(storedId) && storedId === legacyId);
}
