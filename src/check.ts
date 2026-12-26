/**
 * The JSON parts read back and held to SPEC.md: the fields it names must be what it says, and a field it does not name is ignored
 * (section 9). Nothing here trusts the file (section 10). The answer is the part as its type, or an IfccError that says where.
 */
import { IfccError } from './errors';
import type { IfccClashResults, IfccContents, IfccEdits, IfccIdsResults, IfccResults } from './format';
import { isSafeId, isSafePath } from './names';

type Check = (value: unknown, at: string) => void;

const refuse = (at: string, why: string): never => { throw new IfccError('bad-contents', `${at} ${why}`); };
const SHA = /^[0-9a-f]{64}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const text = (max = Infinity): Check => (value, at) => { if (typeof value !== 'string' || value.length > max) refuse(at, 'is not a text'); };
const name: Check = (value, at) => { text(1_000)(value, at); if (value === '') refuse(at, 'is empty'); };
const matching = (pattern: RegExp, what: string): Check => (value, at) => { if (typeof value !== 'string' || !pattern.test(value)) refuse(at, `is not ${what}`); };
const time = matching(TIME, 'a UTC time');
const sha256 = matching(SHA, 'a SHA-256');
const path: Check = (value, at) => { if (typeof value !== 'string' || !isSafePath(value)) refuse(at, 'is not an entry name'); };
const id: Check = (value, at) => { if (typeof value !== 'string' || !isSafeId(value)) refuse(at, 'is not an id'); };
const number: Check = (value, at) => { if (typeof value !== 'number' || !Number.isFinite(value)) refuse(at, 'is not a number'); };
const count: Check = (value, at) => { if (!Number.isSafeInteger(value) || (value as number) < 0) refuse(at, 'is not a count'); };
const one = (...values: readonly unknown[]): Check => (value, at) => { if (!values.includes(value)) refuse(at, `is not one of ${values.join(', ')}`); };
const list = (item: Check): Check => (value, at) => {
  if (!Array.isArray(value)) return refuse(at, 'is not a list');
  for (let i = 0; i < value.length; i++) item(value[i], `${at}[${i}]`);
};
/** An object with these fields; one whose name ends with ? may be missing. */
const object = (fields: Record<string, Check>): Check => {
  const known = Object.entries(fields).map(([key, check]) => ({ key: key.replace(/\?$/, ''), optional: key.endsWith('?'), check }));
  return (value, at) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return refuse(at, 'is not an object');
    for (const field of known) {
      // Its own fields alone: a file's "constructor" is never the object's.
      const found: unknown = Object.hasOwn(value, field.key) ? (value as Record<string, unknown>)[field.key] : undefined;
      if (found === undefined) { if (!field.optional) refuse(`${at}.${field.key}`, 'is missing'); } else field.check(found, `${at}.${field.key}`);
    }
  };
};

const value: Check = (found, at) => {
  if (Array.isArray(found)) return list(text())(found, at);
  if (typeof found === 'number') return number(found, at);
  if (typeof found !== 'boolean') text()(found, at);
};
const plainValue: Check = (found, at) => {
  if (Array.isArray(found)) refuse(at, 'is not one value');
  if (found !== null) value(found, at);
};
const point: Check = (found, at) => { list(number)(found, at); if ((found as number[]).length !== 3) refuse(at, 'is not a point'); };
const globalId = matching(/^\S{1,64}$/, 'a GlobalId');
/** An element named by its GlobalId, its number in the IFC file, or both. */
const named = (fields: Record<string, Check>): Check => {
  const whole = object({ 'globalId?': globalId, 'stepId?': count, ...fields });
  return (found, at) => {
    whole(found, at);
    const { globalId: guid, stepId } = found as { globalId?: unknown; stepId?: unknown };
    if (guid === undefined && stepId === undefined) refuse(at, 'has no globalId and no stepId');
  };
};

const program = object({ name, 'version?': text(200), 'url?': text(2_000) });
const counts = { passed: count, failed: count, untested: count, 'unknown?': count };
const idsSummary = object({ elements: count, ...counts, 'withMarks?': object(counts) });
const clashSummary = object({ clashes: count, issues: count, 'leftOut?': count });
const result: Check = (found, at) => {
  object({ id, kind: one('ids', 'clash'), test: id, models: list(id), 'checkedAt?': time, 'checkedWith?': program, 'withEdits?': one(true), path })(found, at);
  object({ summary: (found as { kind: string }).kind === 'ids' ? idsSummary : clashSummary })(found, at);
};
const contents = object({
  savedAt: time,
  savedWith: program,
  project: object({ name, 'description?': text(), 'stage?': text(200), 'id?': text(200), 'url?': text(2_000) }),
  models: list(object({ id, name, 'discipline?': text(200), 'revision?': text(200), 'schema?': text(200), bytes: count, sha256, 'path?': path })),
  tests: list(object({ id, kind: one('ids', 'clash'), name, 'version?': text(200), path })),
  results: list(result),
  topics: list(object({ kind: one('bcf'), 'version?': text(200), 'count?': count, path })),
  documents: list(object({ title: name, path })),
  files: list(object({ path, bytes: count, sha256 })),
});

const requirementKinds = ['property', 'attribute', 'entity', 'classification', 'material', 'part-of'];
const allowed = object({
  'values?': list(text()), 'pattern?': text(), 'min?': number, 'max?': number, 'above?': number, 'below?': number, 'length?': count, 'minLength?': count, 'maxLength?': count,
});
const failure = object({
  specification: count, 'requirement?': count, reason: one('missing', 'empty', 'wrong-value', 'wrong-type', 'not-allowed', 'other'), 'value?': value, 'unit?': text(100),
});
const idsResults = object({
  test: id, model: id, summary: idsSummary,
  specifications: list(object({
    id: count, name: text(), 'identifier?': text(), 'description?': text(), 'severity?': one('warning'), status: one('pass', 'fail', 'not-applicable', 'unknown'), applicable: count, passed: count, failed: count,
    requirements: list(object({
      id: count, kind: one(...requirementKinds), 'group?': text(), name: text(), use: one('required', 'optional', 'prohibited'),
      'allowed?': allowed, 'dataType?': text(200),
    })),
  })),
  elements: list(named({
    class: text(200), 'name?': text(), 'storey?': text(), status: one('pass', 'fail', 'untested', 'unknown'), 'outside?': one(true),
    'passed?': list(count), 'failed?': list(failure), 'unknown?': list(count), 'warnings?': list(failure),
  })),
  'marks?': list(object({ globalId, kind: one(...requirementKinds, 'element'), 'group?': text(), name: text(), mark: one('issue', 'not-an-issue'), 'note?': text(), 'by?': text(1_000), 'at?': time })),
});
const side = named({ model: id, class: text(200), 'name?': text(), 'storey?': text() });
const clashType = one('hard', 'clearance', 'duplicate');
const clashResults = object({
  test: id, models: list(id), summary: clashSummary,
  clashes: list(object({ id: count, type: clashType, a: side, b: side, distance: number, 'point?': point })),
  issues: list(object({
    id, type: clashType, priority: one('critical', 'major', 'normal', 'minor'), status: one('open', 'in-progress', 'on-hold', 'closed', 'not-an-issue'), clashes: list(count), 'point?': point, 'topic?': text(200), 'note?': text(),
  })),
});
const edits = object({
  edits: list(object({ model: id, globalId, set: name, property: name, before: plainValue, after: plainValue, 'by?': text(1_000), 'at?': time })),
});

/** The part is one of ours, and of a version this code reads. */
function known(value: unknown, format: string, code: 'not-ifcc' | 'bad-contents', where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || (value as { format?: unknown }).format !== format) throw new IfccError(code, where);
  const { version } = value as { version?: unknown };
  if (typeof version !== 'string' || !/^\d+\.\d+$/.test(version)) throw new IfccError('bad-contents', `${where}.version is not a version`);
  if (!version.startsWith('1.')) throw new IfccError('other-version', version);
  return value as Record<string, unknown>;
}

const repeated = (ids: readonly string[]): string | undefined => {
  const seen = new Set<string>();
  return ids.find((one) => seen.size === seen.add(one.toLowerCase()).size);
};

/** ifcc.json, its references included: each id once, each test and model a result names is there, each path is in `files` once. */
export function checkContents(value: unknown): IfccContents {
  const read = known(value, 'ifcc', 'not-ifcc', 'ifcc.json') as unknown as IfccContents;
  contents(read, 'ifcc.json');
  for (const part of ['models', 'tests', 'results'] as const) {
    const twice = repeated(read[part].map((one) => one.id));
    if (twice !== undefined) refuse(`ifcc.json.${part}`, `has ${twice} twice`);
  }
  const twice = repeated(read.files.map((one) => one.path));
  if (twice !== undefined) refuse('ifcc.json.files', `has ${twice} twice`);
  const files = new Set(read.files.map((one) => one.path));
  const paths = [...read.models, ...read.tests, ...read.results, ...read.topics, ...read.documents].flatMap((one) => one.path ?? []);
  for (const one of paths) if (!files.has(one)) refuse('ifcc.json.files', `does not name ${one}`);
  const models = new Set(read.models.map((one) => one.id));
  const tests = new Map(read.tests.map((one) => [one.id, one.kind]));
  for (const one of read.results) {
    if (tests.get(one.test) !== one.kind) refuse(`result ${one.id}`, `names the test ${one.test}, which is not there`);
    for (const model of one.models) if (!models.has(model)) refuse(`result ${one.id}`, `names the model ${model}, which is not there`);
  }
  return read;
}

const WHERE = 'results';
/** A results file, and that its parts agree: the references, and the summary's sums. */
export function checkResults(value: unknown): IfccResults {
  const read = known(value, 'ifcc-results', 'bad-contents', WHERE);
  if (read.kind === 'ids') {
    idsResults(read, WHERE);
    return agreeing(read as unknown as IfccIdsResults);
  }
  if (read.kind !== 'clash') refuse(`${WHERE}.kind`, 'is not ids or clash');
  clashResults(read, WHERE);
  const clash = read as unknown as IfccClashResults;
  const ids = new Set(clash.clashes.map((one) => one.id));
  if (ids.size !== clash.clashes.length) refuse(`${WHERE}.clashes`, 'has an id twice');
  for (const issue of clash.issues) for (const one of issue.clashes) if (!ids.has(one)) refuse(`issue ${issue.id}`, `names the clash ${one}, which is not there`);
  if (clash.summary.clashes !== clash.clashes.length || clash.summary.issues !== clash.issues.length) refuse(`${WHERE}.summary`, 'does not match its lists');
  return clash;
}

function agreeing(read: IfccIdsResults): IfccIdsResults {
  const { summary } = read;
  const elements = read.elements.filter((one) => !one.outside);
  const counted = { pass: 0, fail: 0, untested: 0, unknown: 0 };
  for (const one of elements) counted[one.status] += 1;
  const specifications = new Map(read.specifications.map((one) => [one.id, new Set(one.requirements.map((need) => need.id))]));
  if (specifications.size !== read.specifications.length) refuse(`${WHERE}.specifications`, 'has an id twice');
  for (const element of read.elements) {
    const who = `element ${element.globalId ?? `#${element.stepId}`}`;
    for (const one of [...element.passed ?? [], ...element.unknown ?? []]) if (!specifications.has(one)) refuse(who, `names the specification ${one}, which is not there`);
    for (const one of [...element.failed ?? [], ...element.warnings ?? []]) {
      const needs = specifications.get(one.specification);
      if (!needs || (one.requirement !== undefined && !needs.has(one.requirement))) refuse(who, 'fails a requirement that is not there');
    }
  }
  const { withMarks } = summary;
  if (withMarks && withMarks.passed + withMarks.failed + withMarks.untested + (withMarks.unknown ?? 0) !== summary.elements) refuse(`${WHERE}.summary.withMarks`, 'does not match its elements');
  if (summary.elements !== elements.length || summary.passed !== counted.pass || summary.failed !== counted.fail
    || summary.untested !== counted.untested || (summary.unknown ?? 0) !== counted.unknown) refuse(`${WHERE}.summary`, 'does not match its elements');
  return read;
}

export function checkEdits(value: unknown): IfccEdits {
  const read = known(value, 'ifcc-edits', 'bad-contents', 'edits');
  edits(read, 'edits');
  return read as unknown as IfccEdits;
}
