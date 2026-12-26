import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { checkContents, checkEdits, checkResults, openIfcc, writeIfcc } from '../src';
import { sampleInput } from './sample';

const here = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const ajv = new Ajv({ allErrors: true });
const schemas = Object.fromEntries(['ifcc', 'results', 'edits'].map((name) => [name, ajv.compile(JSON.parse(here(`schema/${name}.schema.json`)) as object)]));
const faults = (name: string, value: unknown) => {
  schemas[name]?.(value);
  return schemas[name]?.errors ?? [];
};
const schemaOf = (value: { format: string }) => ({ ifcc: 'ifcc', 'ifcc-results': 'results', 'ifcc-edits': 'edits' })[value.format] as string;

describe('the schemas and the reader', () => {
  it('both take what the writer writes', async () => {
    const { contents, results, edits } = await openIfcc(await writeIfcc(await sampleInput()));
    expect(faults('ifcc', contents)).toEqual([]);
    for (const one of contents.results) expect(faults('results', await results(one))).toEqual([]);
    expect(faults('edits', { format: 'ifcc-edits', version: '1.0', edits: await edits() })).toEqual([]);
  });

  it('take every example of SPEC.md', () => {
    const examples = Array.from(here('SPEC.md').matchAll(/```json\n([\s\S]*?)```/g), (one) => JSON.parse(one[1] as string) as { format: string });
    expect(examples.map((one) => one.format)).toEqual(['ifcc', 'ifcc-results', 'ifcc-results', 'ifcc-edits']);
    for (const one of examples) expect(faults(schemaOf(one), one), one.format).toEqual([]);
  });

  /** Each field taken away and each one made a wrong type, one at a time: the two must give the same answer. */
  it('refuse the same things', async () => {
    const { contents, results, edits } = await openIfcc(await writeIfcc(await sampleInput()));
    const parts: [string, unknown, (value: unknown) => unknown][] = [
      ['ifcc', contents, checkContents],
      ...await Promise.all(contents.results.map(async (one) => ['results', await results(one), checkResults] as [string, unknown, (value: unknown) => unknown])),
      ['edits', { format: 'ifcc-edits', version: '1.0', edits: await edits() }, checkEdits],
    ];
    let tried = 0;
    let refused = 0;
    for (const [name, whole, check] of parts) {
      for (const path of pathsOf(whole)) {
        for (const wrong of [undefined, null, -1, { x: 1 }, 'not one of these words']) {
          const copy = structuredClone(whole);
          const holder = path.slice(0, -1).reduce<Record<string, unknown>>((at, key) => at[key] as Record<string, unknown>, copy as Record<string, unknown>);
          const key = path.at(-1) as string;
          if (wrong === undefined) { if (Array.isArray(holder)) continue; delete holder[key]; } else holder[key] = wrong;
          const schemaTakes = faults(name, copy).length === 0;
          let answer = '';
          try { check(copy); } catch (error) { answer = (error as Error).message; }
          tried += 1;
          if (answer) refused += 1;
          // The reader also holds the parts together (a reference, a sum), which a schema cannot say.
          const beyond = / is not there|does not match|does not name|twice/.test(answer);
          expect(schemaTakes, `${name} ${path.join('.')} = ${JSON.stringify(wrong)}: ${answer}`).toBe(answer === '' || beyond);
        }
      }
    }
    expect(tried).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(300);
  });
});

const python = process.platform === 'win32' ? 'python' : 'python3';
const hasPython = (() => {
  try {
    execFileSync(python, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

describe.runIf(hasPython)('the Python the texts show', () => {
  /** The first Python block of a text, run beside the example under the name the texts give it. */
  function run(text: string): string {
    const folder = mkdtempSync(join(tmpdir(), 'ifcc-'));
    try {
      copyFileSync(fileURLToPath(new URL('../examples/Cafeteria-without-models.ifcc', import.meta.url)), join(folder, 'Cafeteria.ifcc'));
      const code = /```python\n([\s\S]*?)```/.exec(here(text))?.[1] as string;
      return execFileSync(python, ['-c', code], { cwd: folder, encoding: 'utf8' });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  it('runs as it stands', () => {
    expect(run('README.md')).toContain("AR-01.sample-checks {'elements': 1245,");
  });
});

function pathsOf(value: unknown, at: string[] = []): string[][] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) => [[...at, key], ...pathsOf(one, [...at, key])]);
}
