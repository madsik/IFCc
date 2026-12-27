# IFCc

**The IFC central file.** Federation brings a project's IFC models together, and an `.ifcc` file is the result: the IFC
models of every discipline, the tests they were checked against, what the checks found, the issues and the report. IFCc is the open
standard for federated BIM models.

- **Simple.** One file, an ordinary zip. Rename it to `.zip` and look inside.
- **Open.** IFC, IDS, BCF and JSON, each as it is. Unpacked, the files work in
  any program that opens them today. Anyone may build the format itself into their own program, without asking us.
- **Easy for AI.** An AI assistant needs a zip reader and JSON, no IFC library. The Cafeteria's four IFC models are about five million
  tokens; the list of contents with the numbers of every check is about 1,700.

Made by Madars Siksna for [IFC Checker](https://ifcchecker.com), and open to every other program.

**Version 1.0.** Later 1.x versions only add to it, so a file made today stays readable. Tell us in the issues what your program would
need.

- [SPEC.md](SPEC.md) describes the format.
- `schema/` holds JSON Schemas for `ifcc.json`, the results and the corrected values.
- `src/` is a reader and a writer in TypeScript with no dependency, for a browser, a worker or Node 22.
- `skill/ifcc/` teaches an AI assistant to read, check and make these files, as an Agent Skill: short instructions and one Python
  script with no dependency.
- `examples/Cafeteria.ifcc` is a whole project: four IFC models, one IDS, one clash test, the results of both, the issues as BCF and a
  table. `examples/Cafeteria-without-models.ifcc` is the same project with the models named by their fingerprints only.

It is not a buildingSMART standard and not a new version of IFC: it carries IFC, IDS and BCF as they are.

## Federation makes the central file

1. Every discipline keeps its own IFC file.
2. Federation brings them together. They are looked at and checked as one building.
3. The central file is what comes out: each IFC file byte for byte as it was, with what was checked and what was found.

It is the project as it was when it was saved, to hand over, keep or check again. It is not a live file that several people work in
at once, as a central model in Revit is.

## What is a federated model?

A federated model is several models that belong together and stay apart: the architect's, the structure's, the ventilation's. Each
team keeps its own file, and all of them are looked at and checked as one building. Made of IFC files, a federated BIM model is also
called a federated IFC model.

An IFC file holds one of those models. IFCc holds all of them together, each IFC file byte for byte as it was, with what the federated
model was checked against and what was found.

## Read one with nothing but a zip library

```python
import json, zipfile

z = zipfile.ZipFile('Cafeteria.ifcc')
project = json.loads(z.read('ifcc.json'))
for result in project['results']:
    print(result['id'], result['summary'])
```

## Pack a folder of models into one

```
python skill/ifcc/scripts/ifcc.py pack --name "My project" --out "My project.ifcc" models/*.ifc requirements.ids issues.bcf
python skill/ifcc/scripts/ifcc.py check "My project.ifcc"
```

## Read and write one in TypeScript

```ts
import { openIfcc, writeIfcc } from './src';

const file = await openIfcc(blob);
file.contents.project.name;
const results = await file.results(file.contents.results[0]);
const model = await file.file('models/AR-01.ifc');

const saved = await writeIfcc({ savedAt: new Date(), savedWith: { name: 'My tool' }, project: { name: 'Cafeteria' }, models: [] });
```

`openIfcc` trusts nothing: names, sizes, fingerprints and every JSON part are checked before they are used, and what is wrong is an
`IfccError` with a code. A part is unpacked when you ask for it, never past the size the file states. Set your own limit on that size:
`openIfcc(blob, { maxJson })` for the JSON parts, `file.file(path, most)` for any other. `writeIfcc` refuses what `openIfcc` would
refuse.

## Work on it

`npm install`, `npm test` and `npm run typecheck`. The schemas, the types and the reader say the same thing three times, and
`test/schema.test.ts` holds them together by changing every field of a real file.

## Contribute

Say what is missing or wrong in an [issue](https://github.com/madsik/ifcc/issues), best with a real case: which program, which file, what
got lost. A change to the format comes with its line in `SPEC.md`, the schema and a test. What you send comes in under the licences
below.

## Licence

- The specification, `SPEC.md`, is under [CC BY 4.0](LICENSE-SPEC).
- The schemas, the code, the tests, the skill and the examples are under [Apache 2.0](LICENSE).
- Copyright 2026 Madars Siksna, IFC Checker. We claim no patents on the format.
- The licences do not cover the name IFC Checker or its logo.
