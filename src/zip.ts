/**
 * The archive itself (SPEC.md 1), read and written over Blobs with the web's own streams, so a model of a gigabyte is never held whole
 * in memory and no library is needed. Reading goes by the central directory, as every zip tool does; writing gives each local header its
 * CRC and both sizes, and ZIP64 only where a number asks for it. APPNOTE 6.3.10.
 */
import { IfccError } from './errors';
import { isSafePath } from './names';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;
const FULL32 = 0xffffffff;
const FULL16 = 0xffff;
/** The end record with the longest comment a zip may have. */
const TAIL = 22 + FULL16;
/** Far more entries than a project has. */
const MAX_ENTRIES = 100_000;
/** The central directory is read whole; at this size it would hold about a million entries. */
const MAX_DIRECTORY = 64_000_000;

const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 of the bytes after those `previous` covers. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  let crc = ~previous >>> 0;
  for (let i = 0; i < bytes.length; i++) crc = (TABLE[(crc ^ (bytes[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  return ~crc >>> 0;
}

type Bytes = Uint8Array<ArrayBuffer>;
const viewOf = async (blob: Blob): Promise<DataView> => new DataView(await blob.arrayBuffer());

// ------------------------------------------------------------------------------------------------- reading

export interface ZipEntry {
  path: string;
  /** Unpacked, as the archive states it; reading stops an entry that grows past it. */
  bytes: number;
  packed: number;
  /** The entry unpacked, checked against its size and CRC as it comes. Its end is an error when they differ. */
  stream(): Promise<ReadableStream<Bytes>>;
}

/** The archive's entries by name, folders left out. Refuses what SPEC.md 1 does not allow. */
export async function readZip(file: Blob): Promise<Map<string, ZipEntry>> {
  const { at, size, count } = await directoryOf(file);
  if (count > MAX_ENTRIES || size > MAX_DIRECTORY) throw new IfccError('too-large', 'the list of entries');
  const view = await viewOf(file.slice(at, at + size));
  const entries = new Map<string, ZipEntry>();
  const seen = new Set<string>();
  /** The first thing wrong, said once the list holds no encrypted entry: what is in a locked archive need not be named as here. */
  let wrong: IfccError | null = null;
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > view.byteLength || view.getUint32(p, true) !== CENTRAL) throw new IfccError('not-a-zip', 'a broken list of entries');
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const crc = view.getUint32(p + 16, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const next = p + 46 + nameLength + extraLength + commentLength;
    if (next > view.byteLength) throw new IfccError('not-a-zip', 'a broken list of entries');
    const path = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + p + 46, nameLength));
    const sizes = sizes64(view, p, p + 46 + nameLength, extraLength);
    p = next;
    const folder = path.endsWith('/');
    if (!isSafePath(folder ? path.slice(0, -1) : path)) wrong ??= new IfccError('bad-name', JSON.stringify(path));
    if (seen.has(path.toLowerCase())) wrong ??= new IfccError('repeated-name', path);
    seen.add(path.toLowerCase());
    if (folder) continue;
    // Bit 0: encrypted; bit 6: strongly; bit 13: the directory's own values are masked.
    if (flags & 0x2041) throw new IfccError('encrypted', path);
    if (method !== 0 && method !== 8) wrong ??= new IfccError('unsupported-zip', `${path}, method ${method}`);
    entries.set(path, { path, bytes: sizes.bytes, packed: sizes.packed, stream: () => unpacked(file, path, method, crc, sizes) });
  }
  if (wrong) throw wrong;
  return entries;
}

/** Where the central directory is: from the end record, or the ZIP64 one it points to. */
async function directoryOf(file: Blob): Promise<{ at: number; size: number; count: number }> {
  const from = Math.max(0, file.size - TAIL);
  const tail = await viewOf(file.slice(from));
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) !== END || i + 22 + tail.getUint16(i + 20, true) !== tail.byteLength) continue;
    const plain = { at: tail.getUint32(i + 16, true), size: tail.getUint32(i + 12, true), count: tail.getUint16(i + 10, true) };
    if (plain.at !== FULL32 && plain.size !== FULL32 && plain.count !== FULL16) return within(plain, file);
    const locator = from + i - 20;
    if (locator < 0) break;
    const pointer = await viewOf(file.slice(locator, locator + 20));
    if (pointer.byteLength !== 20 || pointer.getUint32(0, true) !== LOCATOR64) return within(plain, file);
    const record = await viewOf(file.slice(big(pointer, 8), big(pointer, 8) + 56));
    if (record.byteLength !== 56 || record.getUint32(0, true) !== END64) break;
    return within({ at: big(record, 48), size: big(record, 40), count: big(record, 32) }, file);
  }
  throw new IfccError('not-a-zip');
}

function within<T extends { at: number; size: number }>(place: T, file: Blob): T {
  if (place.at + place.size > file.size) throw new IfccError('not-a-zip', 'cut short');
  return place;
}

/** A 64 bit number a file of today can have; one past 2^53 is no size. */
function big(view: DataView, at: number): number {
  const value = view.getBigUint64(at, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new IfccError('not-a-zip', 'an impossible size');
  return Number(value);
}

interface Place { bytes: number; packed: number; at: number }

/** An entry's sizes and place, from its ZIP64 field where the plain ones are full. */
function sizes64(view: DataView, entry: number, extra: number, length: number): Place {
  const place: Place = { packed: view.getUint32(entry + 20, true), bytes: view.getUint32(entry + 24, true), at: view.getUint32(entry + 42, true) };
  if (place.packed !== FULL32 && place.bytes !== FULL32 && place.at !== FULL32) return place;
  for (let p = extra; p + 4 <= extra + length;) {
    const size = view.getUint16(p + 2, true);
    if (view.getUint16(p, true) === 1) {
      let q = p + 4;
      const next = () => {
        if (q + 8 > p + 4 + size) throw new IfccError('not-a-zip', 'a broken ZIP64 field');
        const value = big(view, q);
        q += 8;
        return value;
      };
      // In this order, and only those whose plain number is full.
      if (place.bytes === FULL32) place.bytes = next();
      if (place.packed === FULL32) place.packed = next();
      if (place.at === FULL32) place.at = next();
      return place;
    }
    p += 4 + size;
  }
  return place;
}

/** An entry's bytes as the archive holds them. */
async function packedOf(file: Blob, path: string, place: Place): Promise<Blob> {
  const head = await viewOf(file.slice(place.at, place.at + 30));
  if (head.byteLength !== 30 || head.getUint32(0, true) !== LOCAL) throw new IfccError('damaged', path);
  const from = place.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  if (from + place.packed > file.size) throw new IfccError('damaged', path);
  return file.slice(from, from + place.packed);
}

async function unpacked(file: Blob, path: string, method: number, crc: number, place: Place): Promise<ReadableStream<Bytes>> {
  const packed = (await packedOf(file, path, place)).stream() as ReadableStream<Bytes>;
  const plain = method === 0 ? packed : packed.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Bytes, Bytes>);
  let seen = 0;
  let sum = 0;
  return plain.pipeThrough(new TransformStream<Bytes, Bytes>({
    transform(chunk, out) {
      seen += chunk.length;
      if (seen > place.bytes) throw new IfccError('damaged', `${path} is larger than the archive says`);
      sum = crc32(chunk, sum);
      out.enqueue(chunk);
    },
    flush() {
      if (seen !== place.bytes || sum !== crc) throw new IfccError('damaged', path);
    },
  }));
}

// -------------------------------------------------------------------------------------------------- locked

/** The method and the extra field of an entry encrypted with AES, as WinZip describes them (AE-1 and AE-2). */
const AES_METHOD = 99;
const AES_FIELD = 0x9901;

/** The one entry of a locked file (SPEC.md 12), still encrypted: the salt, the two bytes a password is tried by, the data and its code. */
export interface LockedPart {
  data: Blob;
  /** The length of the key: 1 is 128 bits, 2 is 192, 3 is 256. */
  strength: 1 | 2 | 3;
  /** What the data is once it is decrypted: stored or deflated, and how large it then unpacks to. */
  method: 0 | 8;
  bytes: number;
}

/** What is locked in a file with one entry encrypted with AES; null for any other archive. Its name is never read: it says nothing. */
export async function lockedPart(file: Blob): Promise<LockedPart | null> {
  const { at, size, count } = await directoryOf(file);
  if (count !== 1 || size > MAX_DIRECTORY) return null;
  const view = await viewOf(file.slice(at, at + size));
  if (view.byteLength < 46 || view.getUint32(0, true) !== CENTRAL) return null;
  // Encrypted, and neither of the two ways of PKWARE's own.
  if ((view.getUint16(8, true) & 0x2041) !== 1 || view.getUint16(10, true) !== AES_METHOD) return null;
  const extra = 46 + view.getUint16(28, true);
  const end = extra + view.getUint16(30, true);
  if (end > view.byteLength) return null;
  const place = sizes64(view, 0, extra, end - extra);
  for (let p = extra; p + 4 <= end; p += 4 + view.getUint16(p + 2, true)) {
    if (view.getUint16(p, true) !== AES_FIELD || view.getUint16(p + 2, true) !== 7 || p + 11 > end) continue;
    const strength = view.getUint8(p + 8);
    const method = view.getUint16(p + 9, true);
    if (strength < 1 || strength > 3 || (method !== 0 && method !== 8)) return null;
    return { data: await packedOf(file, 'the locked part', place), strength: strength as 1 | 2 | 3, method, bytes: place.bytes };
  }
  return null;
}

/** An archive of one entry that is encrypted already with AES-256 (AE-2, which keeps no checksum of what is inside). */
export function lockedZip(path: string, { data, bytes }: Pick<LockedPart, 'data' | 'bytes'>, { modified, zip64 = false }: ZipWriteOptions): Blob {
  const large = zip64 || bytes >= FULL32 || data.size >= FULL32;
  const [time, date] = dosTime(modified);
  const aes = new Uint8Array([AES_FIELD & 0xff, AES_FIELD >> 8, 7, 0, 2, 0, 0x41, 0x45, 3, 0, 0]);
  const extra = new Uint8Array([...(large ? field64([bytes, data.size]) : NONE), ...aes]);
  const fields: HeaderFields = {
    version: 51, flags: 1, method: AES_METHOD, time, date, crc: 0, packed: large ? FULL32 : data.size, bytes: large ? FULL32 : bytes,
    name: new TextEncoder().encode(path), extra,
  };
  const local = header(LOCAL, fields);
  const directory = header(CENTRAL, { ...fields, at: 0 });
  return new Blob([local, data, directory, ...endOf(1, directory.length, local.length + data.size, zip64)]);
}

// ------------------------------------------------------------------------------------------------- writing

export type ZipSource = {
  path: string;
  data: Blob;
  /** Kept as it is: a picture, a PDF or another zip, which packing makes no smaller. */
  stored?: boolean;
} | {
  path: string;
  /** Packed already, as gzipParts takes a gzip apart: it goes in as it is. */
  deflated: Deflated;
};

/** A deflate stream, with what it unpacks to. */
export interface Deflated { packed: Blob; bytes: number; crc: number }

/** The magic of a gzip file packed with deflate (RFC 1952). */
const GZIP = [0x1f, 0x8b, 8];

/**
 * A gzip file's deflate stream, with the CRC-32 its end states: what a zip entry holds of the same file, so a model kept gzipped is
 * neither unpacked nor packed again. `bytes`: the file's own size, which the gzip states only by its last 32 bits. Null when it is no
 * gzip, or not of a file of that size: one cut short, or of several parts.
 */
export async function gzipParts(gzip: Blob, bytes: number): Promise<Deflated | null> {
  // The header with its optional fields; a name or a comment longer than this is no gzip a program keeps.
  const head = new Uint8Array(await gzip.slice(0, 4096).arrayBuffer());
  if (gzip.size < 18 || GZIP.some((byte, i) => head[i] !== byte)) return null;
  const flags = head[3] as number;
  if (flags & 0xe0) return null;
  let at = 10;
  if (flags & 4) at += 2 + ((head[at] ?? 0) | ((head[at + 1] ?? 0) << 8));
  // The name, then the comment, each ending with a zero.
  for (const flag of [8, 16]) if (flags & flag) at = head.indexOf(0, at) + 1 || head.length;
  if (flags & 2) at += 2;
  if (at >= head.length || at > gzip.size - 8) return null;
  const end = await viewOf(gzip.slice(gzip.size - 8));
  if (end.getUint32(4, true) !== bytes % 2 ** 32) return null;
  return { packed: gzip.slice(at, gzip.size - 8), bytes, crc: end.getUint32(0, true) };
}

export interface ZipWriteOptions {
  /** Every entry's date, read as UTC. */
  modified: Date;
  /** ZIP64 fields everywhere, where nothing asks for them: a test's, since no test writes 4 GiB. */
  zip64?: boolean;
}

/** The entries as one archive, in their order. */
export async function writeZip(entries: readonly ZipSource[], { modified, zip64 = false }: ZipWriteOptions): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Bytes[] = [];
  const names = new Set<string>();
  const [time, date] = dosTime(modified);
  let at = 0;
  for (const source of entries) {
    const { path } = source;
    if (!isSafePath(path)) throw new IfccError('bad-name', JSON.stringify(path));
    if (names.has(path.toLowerCase())) throw new IfccError('repeated-name', path);
    names.add(path.toLowerCase());
    const stored = 'data' in source && source.stored === true;
    const { packed, crc, bytes } = 'data' in source ? { ...await pack(source.data, stored), bytes: source.data.size } : source.deflated;
    const large = zip64 || bytes >= FULL32 || packed.size >= FULL32;
    const far = zip64 || at >= FULL32;
    const name = new TextEncoder().encode(path);
    const same = { method: stored ? 0 : 8, time, date, crc, name };
    const local = header(LOCAL, { ...same, version: large ? 45 : 20, packed: large ? FULL32 : packed.size, bytes: large ? FULL32 : bytes, extra: large ? field64([bytes, packed.size]) : NONE });
    parts.push(local, packed);
    directory.push(header(CENTRAL, { ...same, version: large || far ? 45 : 20, packed: large ? FULL32 : packed.size, bytes: large ? FULL32 : bytes, at: far ? FULL32 : at,
      extra: large || far ? field64([...(large ? [bytes, packed.size] : []), ...(far ? [at] : [])]) : NONE }));
    at += local.length + packed.size;
  }
  const size = directory.reduce((sum, one) => sum + one.length, 0);
  return new Blob([...parts, ...directory, ...endOf(entries.length, size, at, zip64)]);
}

const NONE: Bytes = new Uint8Array(0);

/** The entry packed, and the CRC of it as it was. */
async function pack(data: Blob, stored: boolean): Promise<{ packed: Blob; crc: number }> {
  let crc = 0;
  const counted = (data.stream() as ReadableStream<Bytes>).pipeThrough(new TransformStream<Bytes, Bytes>({
    transform(chunk, out) {
      crc = crc32(chunk, crc);
      out.enqueue(chunk);
    },
  }));
  if (stored) {
    const reader = counted.getReader();
    while (!(await reader.read()).done) { /* The CRC alone: the bytes go into the archive as they are. */ }
    return { packed: data, crc };
  }
  const packed = await new Response(counted.pipeThrough(new CompressionStream('deflate-raw') as unknown as ReadableWritablePair<Bytes, Bytes>)).blob();
  return { packed, crc };
}

interface HeaderFields { version: number; flags?: number; method: number; time: number; date: number; crc: number; packed: number; bytes: number; name: Uint8Array; extra: Uint8Array; at?: number }

function header(kind: typeof LOCAL | typeof CENTRAL, f: HeaderFields): Bytes {
  const central = kind === CENTRAL;
  const fixed = central ? 46 : 30;
  const out = new Uint8Array(fixed + f.name.length + f.extra.length);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (value: number) => { view.setUint16(p, value, true); p += 2; };
  const u32 = (value: number) => { view.setUint32(p, value >>> 0, true); p += 4; };
  u32(kind);
  if (central) u16(f.version);
  u16(f.version); u16(f.flags ?? 0); u16(f.method); u16(f.time); u16(f.date); u32(f.crc); u32(f.packed); u32(f.bytes); u16(f.name.length); u16(f.extra.length);
  // No comment, disk 0, no attributes.
  if (central) { u16(0); u16(0); u16(0); u32(0); u32(f.at ?? 0); }
  out.set(f.name, fixed);
  out.set(f.extra, fixed + f.name.length);
  return out;
}

function field64(values: readonly number[]): Bytes {
  const out = new Uint8Array(4 + values.length * 8);
  const view = new DataView(out.buffer);
  view.setUint16(0, 1, true);
  view.setUint16(2, values.length * 8, true);
  values.forEach((value, i) => { view.setBigUint64(4 + i * 8, BigInt(value), true); });
  return out;
}

function endOf(count: number, size: number, at: number, zip64: boolean): Bytes[] {
  const out: Bytes[] = [];
  if (zip64 || count >= FULL16 || size >= FULL32 || at >= FULL32) {
    const record = new Uint8Array(56 + 20);
    const view = new DataView(record.buffer);
    view.setUint32(0, END64, true);
    view.setBigUint64(4, 44n, true);
    view.setUint16(12, 45, true);
    view.setUint16(14, 45, true);
    view.setBigUint64(24, BigInt(count), true);
    view.setBigUint64(32, BigInt(count), true);
    view.setBigUint64(40, BigInt(size), true);
    view.setBigUint64(48, BigInt(at), true);
    view.setUint32(56, LOCATOR64, true);
    view.setBigUint64(64, BigInt(at + size), true);
    view.setUint32(72, 1, true);
    out.push(record);
    count = FULL16;
    size = FULL32;
    at = FULL32;
  }
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, END, true);
  view.setUint16(8, count, true);
  view.setUint16(10, count, true);
  view.setUint32(12, size, true);
  view.setUint32(16, at, true);
  out.push(end);
  return out;
}

/** A zip's time and date: from 1980, in steps of two seconds. */
function dosTime(when: Date): [number, number] {
  const year = Math.min(2107, Math.max(1980, when.getUTCFullYear()));
  return [
    (when.getUTCHours() << 11) | (when.getUTCMinutes() << 5) | (when.getUTCSeconds() >> 1),
    ((year - 1980) << 9) | ((when.getUTCMonth() + 1) << 5) | when.getUTCDate(),
  ];
}
