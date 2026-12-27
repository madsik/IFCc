import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 as nodeCrc32, deflateRawSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { IfccError } from '../src';
import { idFrom, isSafePath } from '../src/names';
import { crc32, gzipParts, readZip, writeZip, type ZipSource } from '../src/zip';

const folder = mkdtempSync(join(tmpdir(), 'ifcc-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const modified = new Date('2026-12-26T20:00:10Z');
const text = 'The same line again.\n'.repeat(5_000);
const sources = (): ZipSource[] => [
  { path: 'mimetype', data: new Blob(['x/y']), stored: true },
  { path: 'a/long.txt', data: new Blob([text]) },
  { path: 'empty.txt', data: new Blob([]) },
];
const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const codeOf = (work: Promise<unknown>) => work.then(() => 'read', (error: unknown) => (error instanceof IfccError ? error.code : String(error)));
const readAll = async (blob: Blob) => {
  const out: Record<string, string> = {};
  for (const [path, entry] of await readZip(blob)) out[path] = await new Response(await entry.stream()).text();
  return out;
};
/** Python's own zip module, which every reader of this format will meet: its names, sizes and CRC test. */
function python(blob: Uint8Array, name: string): unknown {
  const file = join(folder, name);
  writeFileSync(file, blob);
  const code = 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps([z.testzip(),[[i.filename,i.file_size,i.compress_type,list(i.date_time)] for i in z.infolist()]]))';
  return JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', code, file], { encoding: 'utf8' }));
}
const hasPython = (() => {
  try {
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe('the archive', () => {
  it.each([false, true])('reads back what it wrote, ZIP64 %s', async (zip64) => {
    const blob = await writeZip(sources(), { modified, zip64 });
    expect(await readAll(blob)).toEqual({ mimetype: 'x/y', 'a/long.txt': text, 'empty.txt': '' });
    if (!zip64) expect(blob.size).toBeLessThan(text.length / 10);
  });

  it.runIf(hasPython).each([false, true])('opens in another program, ZIP64 %s', async (zip64) => {
    const when = [2026, 12, 26, 20, 0, 10];
    expect(python(await bytesOf(await writeZip(sources(), { modified, zip64 })), `ours-${zip64}.zip`)).toEqual([null, [
      ['mimetype', 3, 0, when], ['a/long.txt', text.length, 8, when], ['empty.txt', 0, 8, when],
    ]]);
  });

  it.runIf(hasPython)('reads what another program wrote, folders, comments and sizes after the data included', async () => {
    const file = join(folder, 'theirs.zip');
    const code = [
      'import sys,zipfile,io',
      'class Pipe(io.RawIOBase):',
      ' def __init__(s,f): s.f=f',
      ' def writable(s): return True',
      ' def write(s,b): return s.f.write(b)',
      'with open(sys.argv[1],"wb") as f:',
      ' with zipfile.ZipFile(Pipe(f),"w",zipfile.ZIP_DEFLATED) as z:',
      '  z.comment=b"a comment"',
      '  z.writestr("a/","")',
      '  z.writestr("a/b.txt","hello"*1000)',
    ].join('\n');
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', code, file]);
    const { readFileSync } = await import('node:fs');
    expect(await readAll(new Blob([readFileSync(file)]))).toEqual({ 'a/b.txt': 'hello'.repeat(1000) });
  });

  it('counts the CRC as zlib does, also in pieces', () => {
    const bytes = new TextEncoder().encode(text);
    expect(crc32(bytes)).toBe(nodeCrc32(bytes));
    expect(crc32(bytes.subarray(1_000), crc32(bytes.subarray(0, 1_000)))).toBe(nodeCrc32(bytes));
  });
});

describe('an archive that is not right', () => {
  const change = async (edit: (bytes: Uint8Array, view: DataView, central: number) => void, from = sources()) => {
    const bytes = await bytesOf(await writeZip(from, { modified }));
    const view = new DataView(bytes.buffer);
    edit(bytes, view, view.getUint32(bytes.length - 6, true));
    return new Blob([bytes]);
  };

  it('is refused when an entry is encrypted, packed another way, or named twice', async () => {
    expect(await codeOf(readZip(await change((_, view, at) => view.setUint16(at + 8, 1, true))))).toBe('encrypted');
    expect(await codeOf(readZip(await change((_, view, at) => view.setUint16(at + 10, 14, true))))).toBe('unsupported-zip');
    const two = [{ path: 'a.txt', data: new Blob(['1']) }, { path: 'b.txt', data: new Blob(['2']) }];
    expect(await codeOf(readZip(await change((bytes, view, at) => { bytes[at + 46 + 5 + 46] = 'A'.charCodeAt(0); void view; }, two)))).toBe('repeated-name');
    expect(await codeOf(writeZip([two[0] as ZipSource, { path: 'A.TXT', data: new Blob([]) }], { modified }))).toBe('repeated-name');
  });

  it('is said to be encrypted, whatever its entries are named', async () => {
    const one = [{ path: 'aa/bb.txt', data: new Blob(['1']) }];
    const named = (name: string, flags: number) => change((bytes, view, at) => { bytes.set(new TextEncoder().encode(name), at + 46); view.setUint16(at + 8, flags, true); }, one);
    expect(await codeOf(readZip(await named('Harbour b', 1)))).toBe('encrypted');
    expect(await codeOf(readZip(await named('Harbour b', 0)))).toBe('bad-name');
  });

  it('is refused for a name that leaves its folder', async () => {
    const one = [{ path: 'aa/bb.txt', data: new Blob(['1']) }];
    for (const name of ['../bb.txt', '/a/bb.txt', 'a//bb.txt', 'aa\\bb.txt', 'aa/bb..  ', 'C:/bb.txt']) {
      expect(name).toHaveLength(9);
      expect(await codeOf(readZip(await change((bytes, _, at) => bytes.set(new TextEncoder().encode(name), at + 46), one))), name).toBe('bad-name');
    }
  });

  it('stops an entry that is larger than it says, and one whose bytes changed', async () => {
    const read = async (blob: Blob, path: string) => new Response(await (await readZip(blob)).get(path)?.stream()).text();
    const second = 46 + 'mimetype'.length;
    expect(await read(await change(() => {}), 'a/long.txt')).toBe(text);
    await expect(read(await change((_, view, at) => view.setUint32(at + second + 24, 100, true)), 'a/long.txt')).rejects.toThrow();
    await expect(read(await change((bytes) => { bytes[30 + 'mimetype'.length] = 0; }), 'mimetype')).rejects.toThrow();
  });

  it('is refused when it was cut short', async () => {
    const bytes = await bytesOf(await writeZip(sources(), { modified }));
    expect(await codeOf(readZip(new Blob([bytes.subarray(0, bytes.length - 30)])))).toBe('not-a-zip');
    expect(await codeOf(readZip(new Blob([bytes.subarray(200)])))).toBe('not-a-zip');
  });
});

describe('names', () => {
  it('allows the specification\'s and no others', () => {
    for (const good of ['ifcc.json', 'models/AR-01.ifc', 'a_b/c.d.e', '-']) expect(isSafePath(good), good).toBe(true);
    for (const bad of ['', '.', '..', 'a/..', 'a/.hidden', '/a', 'a/', 'a b', 'ē.ifc', 'a.', 'a\u0000b', 'x'.repeat(241)]) expect(isSafePath(bad), bad).toBe(false);
  });

  it('makes an id from any name, each once', () => {
    const taken = new Set<string>();
    expect(['Ēka A (2).ifc', 'eka-a-2.ifc', '建物.ifc', '', '...', 'AR_01.v2.ifc'].map((name) => idFrom(name, taken, 'model')))
      .toEqual(['Eka-A-2', 'eka-a-2-2', 'model', 'model-2', 'model-3', 'AR_01.v2']);
  });

  it('takes a gzip apart, whatever its header holds', async () => {
    const plain = new TextEncoder().encode(text);
    const [packed, tail] = [deflateRawSync(plain), new Uint8Array(8)];
    new DataView(tail.buffer).setUint32(0, crc32(plain), true);
    new DataView(tail.buffer).setUint32(4, plain.length, true);
    const gzip = (flags: number, ...fields: BlobPart[]) => new Blob([new Uint8Array([0x1f, 0x8b, 8, flags, 0, 0, 0, 0, 0, 3]), ...fields, packed, tail]);
    // None, a name, a name and a comment, and every field there is.
    for (const one of [gzip(0), gzip(8, 'a.ifc\0'), gzip(24, 'a.ifc\0', 'mine\0'), gzip(30, new Uint8Array([2, 0, 7, 7]), 'a.ifc\0', 'mine\0', new Uint8Array(2))]) {
      const deflated = await gzipParts(one, plain.length);
      expect(await readAll(await writeZip([{ path: 'a/long.txt', deflated: deflated! }], { modified }))).toEqual({ 'a/long.txt': text });
    }
    expect(await gzipParts(gzip(0), plain.length + 1)).toBeNull();
    expect(await gzipParts(gzip(8, 'x'.repeat(5_000)), plain.length)).toBeNull();
    expect(await gzipParts(new Blob([text]), plain.length)).toBeNull();
  });
});
