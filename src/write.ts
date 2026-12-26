import { checkContents, checkEdits, checkResults } from './check';
import { IfccError } from './errors';
import {
  CONTENTS_PATH, EDITS_PATH, IFCC_MEDIA_TYPE, IFCC_VERSION, MIMETYPE_PATH, README_PATH,
  type IfccClashResults, type IfccContents, type IfccDocument, type IfccEdit, type IfccFile, type IfccIdsResults, type IfccModel, type IfccProgram,
  type IfccProject, type IfccResult, type IfccTest, type IfccTopics,
} from './format';
import { isSafePath } from './names';
import { readmeOf } from './readme';
import { gzipParts, writeZip, type ZipSource } from './zip';

/** A part's bytes, or its text. */
export type IfccData = Blob | Uint8Array<ArrayBuffer> | string;
type Without<T, K extends PropertyKey> = Omit<T, K>;
export type IfccResultInput = {
  id: string;
  checkedAt?: string;
  checkedWith?: IfccProgram;
  withEdits?: true;
  results: Without<IfccIdsResults, 'format' | 'version'> | Without<IfccClashResults, 'format' | 'version'>;
};

export interface IfccInput {
  savedAt: Date;
  savedWith: IfccProgram;
  project: IfccProject;
  /**
   * `data`: the IFC file, for a model that travels inside, or `gzip`, the same file gzipped, which goes in as it is packed. Its SHA-256
   * is the one given, which the caller knows from the check.
   */
  models: ReadonlyArray<Without<IfccModel, 'path'> & { data?: Blob; gzip?: Blob }>;
  tests?: ReadonlyArray<Without<IfccTest, 'path'> & { data: IfccData }>;
  results?: readonly IfccResultInput[];
  topics?: ReadonlyArray<Without<IfccTopics, 'path' | 'kind'> & { id: string; data: IfccData }>;
  edits?: readonly IfccEdit[];
  /** `file`: its name in documents/, such as report.pdf. */
  documents?: ReadonlyArray<Without<IfccDocument, 'path'> & { file: string; data: IfccData }>;
  /** A program's own data: apps/<program>/<name>. */
  apps?: ReadonlyArray<{ program: string; file: string; data: IfccData }>;
  /** The fingerprint of a blob, where the page has a faster or a streaming one than sha256Of. */
  sha256?: (data: Blob) => Promise<string>;
}

/** Packed already: packing them again makes them no smaller. */
const PACKED = /\.(bcf|bcfzip|xlsx|pdf|png|jpe?g|webp|zip|ifczip)$/i;
const blobOf = (data: IfccData): Blob => (data instanceof Blob ? data : new Blob([data]));
const json = (value: unknown): Blob => new Blob([`${JSON.stringify(value)}\n`]);

/** SHA-256 in lower case hex. The browser's own needs the whole of it in memory: a page gives its own for a model of gigabytes. */
export async function sha256Of(data: Blob): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await data.arrayBuffer()));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The project as one .ifcc file. What it writes, openIfcc reads: every part is held to the specification before it goes in. */
export async function writeIfcc(input: IfccInput): Promise<Blob> {
  const { sha256 = sha256Of, tests = [], results = [], topics = [], documents = [], apps = [], edits = [] } = input;
  const entries: ZipSource[] = [];
  const files: IfccFile[] = [];
  const add = async (path: string, data: IfccData, known?: string): Promise<string> => {
    if (!isSafePath(path)) throw new IfccError('bad-name', path);
    const blob = blobOf(data);
    entries.push({ path, data: blob, ...(PACKED.test(path) ? { stored: true } : {}) });
    files.push({ path, bytes: blob.size, sha256: known ?? await sha256(blob) });
    return path;
  };

  const models: IfccModel[] = [];
  for (const { data, gzip, ...model } of input.models) {
    const path = `models/${model.id}.ifc`;
    const deflated = gzip && await gzipParts(gzip, model.bytes);
    if (gzip ? !deflated : data && data.size !== model.bytes) throw new IfccError('bad-contents', `the model ${model.id} is not the file that was checked`);
    if (deflated) {
      if (!isSafePath(path)) throw new IfccError('bad-name', path);
      entries.push({ path, deflated });
      files.push({ path, bytes: model.bytes, sha256: model.sha256 });
    } else if (data) await add(path, data, model.sha256);
    models.push({ ...model, ...(gzip || data ? { path } : {}) });
  }
  const keptTests: IfccTest[] = [];
  for (const { data, ...test } of tests) keptTests.push({ ...test, path: await add(`tests/${test.id}${test.kind === 'ids' ? '.ids' : '.clash.json'}`, data) });
  const keptResults: IfccResult[] = [];
  for (const { results: found, ...check } of results) {
    const whole = checkResults({ format: 'ifcc-results', version: IFCC_VERSION, ...found });
    const path = await add(`results/${check.id}.json`, json(whole));
    keptResults.push(whole.kind === 'ids'
      ? { ...check, kind: 'ids', test: whole.test, models: [whole.model], summary: whole.summary, path }
      : { ...check, kind: 'clash', test: whole.test, models: whole.models, summary: whole.summary, path });
  }
  const keptTopics: IfccTopics[] = [];
  for (const { id, data, ...topic } of topics) keptTopics.push({ kind: 'bcf', ...topic, path: await add(`topics/${id}.bcf`, data) });
  if (edits.length) await add(EDITS_PATH, json(checkEdits({ format: 'ifcc-edits', version: IFCC_VERSION, edits })));
  const keptDocuments: IfccDocument[] = [];
  for (const { file, data, ...document } of documents) keptDocuments.push({ ...document, path: await add(`documents/${file}`, data) });
  for (const { program, file, data } of apps) await add(`apps/${program}/${file}`, data);

  const listed: IfccContents = {
    format: 'ifcc', version: IFCC_VERSION, savedAt: `${input.savedAt.toISOString().slice(0, 19)}Z`, savedWith: input.savedWith, project: input.project,
    models, tests: keptTests, results: keptResults, topics: keptTopics, documents: keptDocuments, files,
  };
  const readme = blobOf(readmeOf(listed));
  files.unshift({ path: README_PATH, bytes: readme.size, sha256: await sha256(readme) });
  checkContents(listed);
  return new Blob([await writeZip([
    { path: MIMETYPE_PATH, data: new Blob([IFCC_MEDIA_TYPE]), stored: true },
    // Written with line ends and indents: a person reads this one.
    { path: CONTENTS_PATH, data: new Blob([`${JSON.stringify(listed, null, 2)}\n`]) },
    { path: README_PATH, data: readme },
    ...entries,
  ], { modified: input.savedAt })], { type: IFCC_MEDIA_TYPE });
}
