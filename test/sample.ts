import type { IfccInput } from '../src';
import { sha256Of } from '../src';

export const IFC = 'ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n'.repeat(200);
export const AT = new Date('2026-12-26T20:00:10Z');

/** A small project with one of everything: a model inside, one that is only named, both kinds of check, topics, edits, a report. */
export async function sampleInput(): Promise<IfccInput> {
  const ifc = new Blob([IFC]);
  return {
    savedAt: AT,
    savedWith: { name: 'IFC Checker', url: 'https://ifcchecker.com' },
    project: { name: 'Ēdnīca Rīgā', url: 'https://ifcchecker.com/#project/1' },
    models: [
      { id: 'AR-01', name: 'Ēdnīca arhitektūra.ifc', discipline: 'AR', schema: 'IFC4', bytes: ifc.size, sha256: await sha256Of(ifc), data: ifc },
      { id: 'ST-02', name: 'Structure.ifc', bytes: 12, sha256: 'a'.repeat(64) },
    ],
    tests: [
      { id: 'walls', kind: 'ids', name: 'Walls', data: '<ids/>' },
      { id: 'coordination', kind: 'clash', name: 'Coordination', data: '{}' },
    ],
    results: [
      { id: 'AR-01.walls', checkedAt: '2026-12-26T19:00:00Z', results: {
        kind: 'ids', test: 'walls', model: 'AR-01', summary: { elements: 3, passed: 1, failed: 1, untested: 1, withMarks: { passed: 2, failed: 0, untested: 1 } },
        specifications: [{ id: 2, name: 'Names', description: 'Every wall has a name.', severity: 'warning', status: 'fail', applicable: 1, passed: 0, failed: 1, requirements: [{ id: 1, kind: 'attribute', name: 'Name', use: 'required' }] }, { id: 1, name: 'Walls have a fire rating', status: 'fail', applicable: 2, passed: 1, failed: 1, requirements: [{ id: 1, kind: 'property', group: 'Pset_WallCommon', name: 'FireRating', use: 'required', dataType: 'IFCLABEL', allowed: { values: ['EI 30'], pattern: 'EI .*', min: 1, max: 2, above: 0, below: 3, length: 5, minLength: 1, maxLength: 9 } }] }],
        elements: [
          { globalId: '2EOxHbuwr97xWAs_xUiKNc', class: 'IfcWall', name: 'Siena 200', status: 'fail', failed: [{ specification: 1, requirement: 1, reason: 'wrong-value', value: 'EI 15' }] },
          { globalId: '09qhK4CfnRyQX5CiIPrf43', class: 'IfcWall', status: 'pass', passed: [1] },
          { stepId: 77, class: 'IfcSlab', status: 'untested', warnings: [{ specification: 2, requirement: 1, reason: 'missing' }] },
          { globalId: '3ZYW59sxj8lei475l7EhLU', stepId: 12, class: 'IfcWallType', status: 'pass', outside: true, passed: [1] },
        ],
        marks: [{ globalId: '2EOxHbuwr97xWAs_xUiKNc', kind: 'property', group: 'Pset_WallCommon', name: 'FireRating', mark: 'not-an-issue', note: 'Agreed.' }],
      } },
      { id: 'coordination', results: {
        kind: 'clash', test: 'coordination', models: ['AR-01', 'ST-02'], summary: { clashes: 1, issues: 1, leftOut: 7 },
        clashes: [{ id: 1, type: 'hard', distance: -0.206, point: [4.489, 0.224, 3.975], a: { model: 'ST-02', globalId: '09qhK4CfnRyQX5CiIPrf43', class: 'IfcColumn' }, b: { model: 'AR-01', globalId: '2EOxHbuwr97xWAs_xUiKNc', class: 'IfcWall' } }],
        issues: [{ id: 'issue-1', type: 'hard', priority: 'critical', status: 'open', clashes: [1], point: [4.489, 0.224, 3.975] }],
      } },
    ],
    topics: [{ id: 'topics', version: '2.1', count: 1, data: new Uint8Array([0x50, 0x4b, 5, 6, ...new Array<number>(18).fill(0)]) }],
    edits: [{ model: 'AR-01', globalId: '2EOxHbuwr97xWAs_xUiKNc', set: 'Pset_WallCommon', property: 'FireRating', before: 'EI 15', after: 'EI 30' }],
    documents: [{ title: 'Report', file: 'report.pdf', data: '%PDF-1.7' }],
    apps: [{ program: 'ifcchecker', file: 'kept.json', data: '{}' }],
  };
}
