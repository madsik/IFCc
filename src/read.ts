import { checkContents, checkEdits, checkResults } from './check';
import { IfccError } from './errors';
import { CONTENTS_PATH, EDITS_PATH, type IfccContents, type IfccEdit, type IfccResult, type IfccResults } from './format';
import { sha256Of } from './write';
import { readZip } from './zip';

export interface IfccReadOptions {
  /** The most a JSON part may unpack to, in bytes. */
  maxJson?: number;
  /** The fingerprint of a blob, where the page has a faster or a streaming one than sha256Of. */
  sha256?: (data: Blob) => Promise<string>;
}

export interface IfccReader {
  contents: IfccContents;
  /**
   * A part by its path, unpacked and held to the size and SHA-256 `files` gives it. One of more than `most` bytes is refused as
   * too-large before a byte of it is unpacked.
   */
  file(path: string, most?: number): Promise<Blob>;
  /** A result of `contents.results`, read and held to the specification. */
  results(of: Pick<IfccResult, 'path'>): Promise<IfccResults>;
  /** The corrected values; none when the file has none. */
  edits(): Promise<IfccEdit[]>;
}

/** Far beyond a project of 500,000 elements, whose results are about 150 MB of JSON. */
const MAX_JSON = 512_000_000;

/** Opens an .ifcc file: the list of contents at once, every other part when it is asked for. Nothing is trusted (SPEC.md 10). */
export async function openIfcc(file: Blob, { maxJson = MAX_JSON, sha256 = sha256Of }: IfccReadOptions = {}): Promise<IfccReader> {
  const entries = await readZip(file);
  const unpack = async (path: string, most = Infinity): Promise<Blob> => {
    const entry = entries.get(path);
    if (!entry) throw new IfccError('missing-file', path);
    if (entry.bytes > most) throw new IfccError('too-large', path);
    const stream = await entry.stream();
    try {
      return await new Response(stream).blob();
    } catch (error) {
      // The browser's own words for a broken stream, or ours for a wrong size or CRC.
      throw error instanceof IfccError ? error : new IfccError('damaged', path);
    }
  };
  const parse = async (blob: Blob, path: string): Promise<unknown> => {
    try {
      return JSON.parse(await blob.text());
    } catch {
      throw new IfccError('bad-contents', `${path} is not JSON`);
    }
  };
  if (!entries.has(CONTENTS_PATH)) throw new IfccError('not-ifcc', `no ${CONTENTS_PATH}`);
  const contents = checkContents(await parse(await unpack(CONTENTS_PATH, maxJson), CONTENTS_PATH));
  const listed = new Map(contents.files.map((one) => [one.path, one]));
  const part = async (path: string, most?: number): Promise<Blob> => {
    const known = listed.get(path);
    if (!known) throw new IfccError('missing-file', path);
    // Before a byte is unpacked, so the size a program showed is the size it gets.
    if (entries.has(path) && entries.get(path)?.bytes !== known.bytes) throw new IfccError('damaged', path);
    const blob = await unpack(path, most);
    if (await sha256(blob) !== known.sha256) throw new IfccError('damaged', path);
    return blob;
  };
  return {
    contents,
    file: part,
    results: async ({ path }) => checkResults(await parse(await part(path, maxJson), path)),
    edits: async () => (listed.has(EDITS_PATH) ? checkEdits(await parse(await part(EDITS_PATH, maxJson), EDITS_PATH)).edits : []),
  };
}
