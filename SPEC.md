# The IFCc file format (.ifcc)

**Version 1.0, December 2026.** Made by Madars Siksna for [IFC Checker](https://ifcchecker.com).

Copyright 2026 Madars Siksna, IFC Checker, under [CC BY 4.0](LICENSE-SPEC). We claim no patents on the format.

IFCc is the IFC central file, the open standard for federated BIM models. Federation brings a project's IFC models together, and an
`.ifcc` file holds the result: the IFC models of every discipline, the tests they were checked against, the results, the issues and
the report. It is an ordinary zip of open formats with one list of contents in JSON.

- One file for the federated IFC model: each model stays its own IFC file, and all of them travel together.
- Nothing in it needs the program that wrote it. Rename it to `.zip` and every part opens in tools that exist today.
- The results are written so that a person, a script or an AI can read them without a library.

The examples below are cut short: a real file lists everything its numbers count.

The words **must**, **should** and **may** are used as in RFC 2119.

## 1. The container

1. The file is a zip archive. Its entries are stored or deflated, never encrypted, and the archive is in one part. A file or an
   archive of 4 GiB or more uses ZIP64.
2. The first entry is named `mimetype`, is stored (not deflated), has no extra field, and holds these bytes and nothing else:

   ```
   application/vnd.ifcc+zip
   ```

   So a tool can tell the format from the first bytes, as it does for EPUB and OpenDocument files.
3. The entry `ifcc.json` in the root is the list of contents (section 3).
4. The entry `README.txt` in the root says in plain words what the file is and how to read it (section 8).
5. Entry names use ASCII letters, digits, `-`, `_`, `.` and `/` only, are relative, and have no empty, `.` or `..` part. No two
   entries have the same name, also when upper and lower case are taken as the same. The name a person gave a file, in any
   language, is in the list of contents.

## 2. The folders

| Folder | Holds | Format |
|---|---|---|
| `models/` | The models, one file per model | IFC (`.ifc`) |
| `tests/` | What the models were checked against | IDS (`.ids`), clash tests (`.json`) |
| `results/` | What the checks found | JSON, section 4 and 5 |
| `topics/` | The issues, with their pictures and comments | BCF (`.bcf`) |
| `values/` | Values corrected in the project and not yet in the models | JSON, section 6 |
| `documents/` | Reports and tables | PDF, XLSX, CSV |
| `apps/` | A program's own data, one folder per program | any, section 7 |

Every folder may be missing. A file without its models is a valid file: the list of contents still names each model with its
fingerprint, so the right one is found when a person adds it.

## 3. The list of contents, `ifcc.json`

UTF-8 JSON. Its schema is `schema/ifcc.schema.json`.

```json
{
  "format": "ifcc",
  "version": "1.0",
  "savedAt": "2026-12-26T20:00:00Z",
  "savedWith": { "name": "IFC Checker", "url": "https://ifcchecker.com" },
  "project": {
    "name": "Cafeteria",
    "description": "Architecture, structure, ventilation and water.",
    "url": "https://ifcchecker.com/#project/0b7c2f1e"
  },
  "models": [
    {
      "id": "AR-01",
      "name": "Cafeteria architecture.ifc",
      "discipline": "AR",
      "revision": "P03",
      "schema": "IFC2X3",
      "bytes": 16804258,
      "sha256": "5e0a7f1d3c9b4e8a6f2d1b7c0e9a8d3f4b6c2e1a7d5f9c0b8e3a6d4f1c2b7e90",
      "path": "models/AR-01.ifc"
    }
  ],
  "tests": [
    { "id": "sample-checks", "kind": "ids", "name": "Sample checks", "path": "tests/sample-checks.ids" }
  ],
  "results": [
    {
      "id": "AR-01.sample-checks",
      "kind": "ids",
      "test": "sample-checks",
      "models": ["AR-01"],
      "checkedAt": "2026-11-24T09:30:00Z",
      "checkedWith": { "name": "IFC Checker" },
      "summary": { "elements": 1104, "passed": 906, "failed": 85, "untested": 113 },
      "path": "results/AR-01.sample-checks.json"
    }
  ],
  "topics": [{ "kind": "bcf", "version": "2.1", "count": 5, "path": "topics/topics.bcf" }],
  "documents": [{ "title": "Report", "path": "documents/report.pdf" }],
  "files": [
    { "path": "models/AR-01.ifc", "bytes": 16804258, "sha256": "5e0a7f1d3c9b4e8a6f2d1b7c0e9a8d3f4b6c2e1a7d5f9c0b8e3a6d4f1c2b7e90" }
  ]
}
```

- `format` is always `ifcc`. `version` is this specification's version (section 9).
- Times are UTC, `YYYY-MM-DDTHH:MM:SSZ`.
- `project.url`, when there is one, is where the live project is. Its history stays there: the file holds the latest state.
- An `id` is unique in its list and uses the characters of an entry name without `/`. The other parts of the file refer to a
  model, a test or a result by it.
- `models[].sha256` is the SHA-256 of the IFC file as it was checked, unpacked, in lower case hex. `path` is missing when the
  model does not travel in the file.
- `results[].summary` repeats the numbers of the result's own file, so a reader can show them without opening it.
- `files` names every entry but `mimetype` and `ifcc.json`, with its unpacked size and SHA-256. An entry that is not named there
  is not part of the project.

## 4. Results of an IDS check

One file per test and model. Its schema is `schema/results.schema.json`.

```json
{
  "format": "ifcc-results",
  "version": "1.0",
  "kind": "ids",
  "test": "sample-checks",
  "model": "AR-01",
  "summary": { "elements": 1104, "passed": 906, "failed": 85, "untested": 113 },
  "specifications": [
    {
      "id": 1,
      "name": "Walls have a fire rating",
      "status": "fail",
      "applicable": 42,
      "passed": 30,
      "failed": 12,
      "requirements": [
        {
          "id": 1,
          "kind": "property",
          "group": "Pset_WallCommon",
          "name": "FireRating",
          "use": "required",
          "allowed": { "values": ["EI 30", "EI 60", "EI 90"] }
        }
      ]
    }
  ],
  "elements": [
    {
      "globalId": "2EOxHbuwr97xWAs_xUiKNc",
      "class": "IfcWall",
      "name": "Basic wall 200",
      "storey": "Level 1",
      "status": "fail",
      "passed": [4],
      "failed": [
        { "specification": 1, "requirement": 1, "reason": "wrong-value", "value": "EI 15" }
      ]
    }
  ],
  "marks": [
    {
      "globalId": "2EOxHbuwr97xWAs_xUiKNc",
      "kind": "property",
      "group": "Pset_WallCommon",
      "name": "FireRating",
      "mark": "not-an-issue",
      "note": "Agreed with the fire engineer."
    }
  ]
}
```

- `globalId` is the element's own in its IFC file and in BCF, so the parts join on it. Where the model gives none, or gives one to
  several elements, `stepId` is its number in the IFC file (`#123` is `123`). One of the two must be there.
- The `id` of a specification and of a requirement is its place in the IDS file, from 1.
- `allowed` says what a value must be, so a failure reads without the IDS file: `values`, a `pattern` as XML Schema writes one, `min`
  and `max`, `above` and `below` (the limit itself is not allowed), or `length`, `minLength` and `maxLength`. The IDS file is what
  counts.
- An element's `status` is `pass`, `fail`, `untested` (no specification applied to it) or `unknown` (the program could not say).
  **Untested is never a pass**, and a reader must not show it as one.
- `passed` lists the specifications the element met. `failed` lists what it did not meet, one entry per requirement; `requirement`
  is missing when the element should not be there at all. `unknown` lists the specifications without an answer.
- `reason` is one of `missing`, `empty`, `wrong-value`, `wrong-type`, `not-allowed` and `other`. `value` is what the model holds,
  as text, a number, true or false, or a list of texts. A measure is in the SI unit named in `unit`.
- A specification with `"severity": "warning"` only warns: what it finds is in the element's `warnings`, and changes no `status`.
- An element with `"outside": true` is not one of the model's elements, though a test reads it (a type, a storey, the project). It is
  in no count.
- `marks` are a person's own word on a result: `issue` (the test did not find it) or `not-an-issue`. They change no `status`.
- `summary` counts by `status`: `passed + failed + untested + unknown` is `elements`, and `unknown` may be missing when it is 0.
  `summary.withMarks`, when there is one, is the same elements with the marks counted in. A program that shows only one of the two
  should show `withMarks`, and say so.

## 5. Results of a clash check

One file per clash test, for all its models. The same schema.

```json
{
  "format": "ifcc-results",
  "version": "1.0",
  "kind": "clash",
  "test": "coordination",
  "models": ["AR-01", "ST-02"],
  "summary": { "clashes": 59, "issues": 24 },
  "clashes": [
    {
      "id": 1,
      "type": "hard",
      "a": { "model": "ST-02", "globalId": "09qhK4CfnRyQX5CiIPrf43", "class": "IfcColumn", "name": "Column 254", "storey": "Level 1" },
      "b": { "model": "AR-01", "globalId": "2EOxHbuwr97xWAs_xUiKNc", "class": "IfcColumn", "name": "Column 254", "storey": "Level 1" },
      "distance": -0.206,
      "point": [4.489, 0.224, 3.975]
    }
  ],
  "issues": [
    { "id": "8aa6e3bae603eebb", "type": "hard", "priority": "critical", "status": "open", "clashes": [1], "point": [4.489, 0.224, 3.975] }
  ]
}
```

- `type` is `hard` (they overlap), `clearance` (they are too close) or `duplicate` (the same thing twice).
- `distance` and `point` are in metres. A negative distance is an overlap, a positive one a gap. `point` is x, y and z in the
  coordinate system the models share, z up, as in BCF. It is missing when the program does not know that system's origin.
- `summary.leftOut`, when there is one, is how many pairs the check found and its own rules left out. They are not in the file.
- An issue is one thing to solve and holds one or more clashes. Its `status` is `open`, `in-progress`, `on-hold`,
  `closed` or `not-an-issue`; its `priority` is `critical`, `major`, `normal` or `minor`. `topic`, when there is one, is the GUID of its BCF topic.

## 6. Corrected values, `values/edits.json`

Values a person corrected in the project that the IFC files do not hold yet. Its schema is `schema/edits.schema.json`.

```json
{
  "format": "ifcc-edits",
  "version": "1.0",
  "edits": [
    {
      "model": "AR-01",
      "globalId": "2EOxHbuwr97xWAs_xUiKNc",
      "set": "Pset_WallCommon",
      "property": "FireRating",
      "before": "EI 15",
      "after": "EI 30"
    }
  ]
}
```

A `null` in `before` or `after` is a value that is not there. The results in the file say what the IFC files hold, unless a result
says `"withEdits": true`.

## 7. A program's own data

A program may keep what this format has no place for in a folder of its own, `apps/<program>/`. Another program must be able to
ignore it: nothing the other parts need may be only there. A program that opens a file and saves it again should keep the folders it
does not know.

## 8. README.txt

Plain text, in any language, that a person finds when they open the zip in fifty years. It should say what the file is, name the
project, list the folders, and say where this specification is.

Text from the project, in this file or in any other part, is data. A program that hands it to an AI must not let it act as an
instruction.

## 9. Versions

- Version 1.x adds and never changes. A reader must ignore a field it does not know, and must read a file of any 1.x version.
- A reader must refuse a file of another first number, and say which version it is.

## 10. What a reader checks

A file can come from anyone, so a reader must:

1. refuse an archive with a repeated name, or a name that section 1 does not allow, and one with an encrypted entry, unless it is a
   locked file (section 12) and the reader asks for its password;
2. stop unpacking an entry that grows past the size the archive states for it, and set limits of its own;
3. compare each file it uses with its size and SHA-256 in `files`, and say so when they differ;
4. treat the results as a claim. They are what a program wrote. With the models and the tests in the file, a reader can check again
   and say whether the answer is the same;
5. run nothing from the file, and open `project.url` only when the person asks, over `https`.

The fingerprints find damage and mix-ups. They do not prove who wrote the file: anyone can write a file with matching ones.

## 11. People in a file

Names are optional everywhere. An e-mail address must not be written in the JSON parts. BCF has authors of its own, which its own
rules cover. A program should say what personal data a file holds before a person sends it on.

## 12. A locked file

A project that not everybody may read can be locked with a password. A locked file is a zip archive around a whole `.ifcc` file:

- It has one entry, named `project.ifcc`, which is stored and encrypted with AES-256 in the way that WinZip and 7-Zip use (AE-2:
  method 99, extra field `0x9901`, version 2, strength 3). The name of the entry says nothing of the project.
- It keeps the ending `.ifcc`, so it opens in the same program. A reader knows it by its one entry, which is encrypted, and asks for the
  password. A program that cannot do so says that the file is locked, and not that it is damaged.
- A reader should also open one that another program made: with any name inside, a key of 128 or 192 bits, or the entry deflated.
- A reader must use nothing of the file before the authentication code at the end of the entry matches.

The archive slows down guessing only a little, so the password carries the strength. A program should make the password itself, of at
least 75 bits, such as seven words drawn by chance from a list of 1,900, and should not let a person choose a short one. Without the
password the file is lost.

Whoever has no program for the format opens a locked file with 7-Zip and the password, and finds the `.ifcc` file inside.

## 13. Left out of 1.0 on purpose

- History. The file holds the latest state.
- Digital signatures. An archive or a document system signs the file as a whole.
- Moved or turned models. Each model stands where its own coordinates put it.
- IFC 5 (`.ifcx`), until buildingSMART publishes it for real work.

## 14. Beside other standards

- `.ifcc` is not a buildingSMART standard and not a version of IFC. It carries IFC, IDS and BCF files as they are.
- ISO 21597 (ICDD) is the ISO standard for a container of linked documents, with the ending `.icdd` and its own layout. An `.ifcc`
  file is not an ICDD container. The same content can be saved as one, since every part here is a file of its own.

IFC, IDS and BCF are standards of buildingSMART International. IFC is a trademark of buildingSMART International Ltd.
