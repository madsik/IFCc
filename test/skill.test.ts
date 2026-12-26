// The skill's script (skill/ifcc/scripts/ifcc.py), which gives an AI assistant the format without this package: what it makes, this
// reader reads, and what this writer makes, it reads and checks. Skipped where there is no Python, as with zip.test.ts.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { openIfcc, writeIfcc } from '../src';
import { readZip, writeZip } from '../src/zip';
import { AT, IFC, sampleInput } from './sample';

const python = process.platform === 'win32' ? 'python' : 'python3';
const script = fileURLToPath(new URL('../skill/ifcc/scripts/ifcc.py', import.meta.url));
const example = fileURLToPath(new URL('../examples/Cafeteria-without-models.ifcc', import.meta.url));
const run = (...args: string[]): string => execFileSync(python, [script, ...args], { encoding: 'utf8', stdio: 'pipe' });
const refusal = (...args: string[]): string => {
  try {
    run(...args);
  } catch (error) {
    return (error as { stderr: string }).stderr;
  }
  return '';
};
const hasPython = (() => {
  try {
    execFileSync(python, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const folder = mkdtempSync(join(tmpdir(), 'ifcc-skill-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const put = (name: string, data: string | Uint8Array): string => {
  writeFileSync(join(folder, name), data);
  return join(folder, name);
};

describe.runIf(hasPython)('the skill for an AI assistant', () => {
  it.each([false, true])('makes a file this reader reads, without the models %s', async (without) => {
    const model = IFC.replace('HEADER;', "HEADER;\nFILE_SCHEMA(('IFC4X3_ADD2'));");
    const files = [put('Ēka A (2).ifc', model), put('eka a (2).IFC', IFC), put('rules.ids', '<ids/>'), put('issues.bcf', 'PK'), put('report.pdf', '%PDF')];
    const out = join(folder, `made-${without}.ifcc`);
    run('pack', '--name', 'Ēka\nRīgā', '--out', out, ...(without ? ['--without-models'] : []), ...files);
    const { contents, file } = await openIfcc(new Blob([readFileSync(out)]));
    expect(contents.project.name).toBe('Ēka\nRīgā');
    expect(contents.models.map(({ id, name, schema }) => [id, name, schema])).toEqual([['Eka-A-2', 'Ēka A (2).ifc', 'IFC4X3_ADD2'], ['eka-a-2-2', 'eka a (2).IFC', undefined]]);
    expect(contents.models.map((one) => one.path)).toEqual(without ? [undefined, undefined] : ['models/Eka-A-2.ifc', 'models/eka-a-2-2.ifc']);
    if (!without) expect(await (await file('models/Eka-A-2.ifc')).text()).toBe(model);
    for (const { path } of [...contents.tests, ...contents.topics, ...contents.documents]) expect((await file(path)).size).toBeGreaterThan(0);
    expect(run('check', out)).toContain('every fingerprint right');
    // Never over a file that is there.
    expect(refusal('pack', '--name', 'x', '--out', out, files[0] as string)).toContain('FileExistsError');
  });

  it('reads the example: its numbers, its failures and its clashes', () => {
    expect(run('check', example)).toContain('10 parts, every fingerprint right');
    expect(run('summary', example)).toContain('elements 1245, passed 1014, failed 87, untested 144');
    expect(run('failures', example, 'firerating').split('\n')[0]).toBe('22 x IfcBeam in AR-01: Pset_BeamCommon / FireRating: wrong-value, holds REI 60; allowed: pattern R ?(15|30|45|60|90|120|180|240)|NPD');
    expect(run('clashes', example).trim().split('\n')).toHaveLength(24);
  });

  it('finds a changed part, a missing one and an unsafe name', async () => {
    const entries = new Map(await Promise.all(Array.from(await readZip(await writeIfcc(await sampleInput())), async ([path, entry]): Promise<[string, Blob]> => [path, await new Response(await entry.stream()).blob()])));
    const save = async (name: string, change: (parts: Map<string, Blob>) => void) => {
      const parts = new Map(entries);
      change(parts);
      return put(name, new Uint8Array(await (await writeZip(Array.from(parts, ([path, data]) => ({ path, data, stored: path === 'mimetype' })), { modified: AT })).arrayBuffer()));
    };
    expect(run('check', await save('whole.ifcc', () => {}))).toContain('Whole');
    expect(refusal('check', await save('changed.ifcc', (parts) => parts.set('models/AR-01.ifc', new Blob([IFC.replace('DATA', 'data')]))))).toContain('models/AR-01.ifc was changed');
    expect(refusal('check', await save('gone.ifcc', (parts) => parts.delete('tests/walls.ids')))).toContain('tests/walls.ids is missing');
    const bytes = readFileSync(join(folder, 'whole.ifcc'));
    for (let at = bytes.indexOf('models/AR-01.ifc'); at >= 0; at = bytes.indexOf('models/AR-01.ifc', at + 1)) bytes.write('../../../AR-1.ifc', at, 16);
    expect(refusal('check', put('unsafe.ifcc', bytes))).toContain('is not allowed');
  });
});
