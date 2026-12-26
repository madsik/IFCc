/**
 * The .ifcc file format 1.0 as types: what SPEC.md describes, one name for each thing in it. Data only, so another program can
 * take this file as it is. The schemas in ../schema say the same to a program in any language; test/schema.test.ts holds the two together.
 */

/** What the first entry of the archive says (SPEC.md 1). Not registered with IANA yet. */
export const IFCC_MEDIA_TYPE = 'application/vnd.ifcc+zip';
export const IFCC_EXTENSION = '.ifcc';
/** The specification this code writes. It reads every 1.x. */
export const IFCC_VERSION = '1.0';

/** The entries with a fixed name. */
export const MIMETYPE_PATH = 'mimetype';
export const CONTENTS_PATH = 'ifcc.json';
export const README_PATH = 'README.txt';
export const EDITS_PATH = 'values/edits.json';

export interface IfccProgram { name: string; version?: string; url?: string }

export interface IfccProject {
  name: string;
  description?: string;
  stage?: string;
  /** The project's id in the program that wrote the file. */
  id?: string;
  /** Where the live project is (https), with its history. */
  url?: string;
}

export interface IfccModel {
  id: string;
  /** The IFC file's name as the person knows it, in any language. */
  name: string;
  discipline?: string;
  revision?: string;
  schema?: string;
  /** Of the unpacked IFC file, as it was checked. */
  bytes: number;
  sha256: string;
  /** Missing when the model does not travel in the file. */
  path?: string;
}

export type IfccTestKind = 'ids' | 'clash';
export interface IfccTest { id: string; kind: IfccTestKind; name: string; version?: string; path: string }

/** How many elements got each answer. `unknown` may be missing when it is 0. */
export interface IfccCounts { passed: number; failed: number; untested: number; unknown?: number }
export interface IfccIdsSummary extends IfccCounts {
  elements: number;
  /** The same elements with the people's marks counted in, when there are marks. */
  withMarks?: IfccCounts;
}
export interface IfccClashSummary {
  clashes: number;
  issues: number;
  /** What the check found and its own rules left out, which is not in the file. */
  leftOut?: number;
}

interface ResultOf<Kind extends IfccTestKind, Summary> {
  id: string;
  kind: Kind;
  test: string;
  models: string[];
  checkedAt?: string;
  checkedWith?: IfccProgram;
  /** The check read the values of values/edits.json, not the IFC files' own. */
  withEdits?: true;
  summary: Summary;
  path: string;
}
export type IfccResult = ResultOf<'ids', IfccIdsSummary> | ResultOf<'clash', IfccClashSummary>;

export interface IfccTopics { kind: 'bcf'; version?: string; count?: number; path: string }
export interface IfccDocument { title: string; path: string }
export interface IfccFile { path: string; bytes: number; sha256: string }

/** ifcc.json, the list of contents (SPEC.md 3). */
export interface IfccContents {
  format: 'ifcc';
  version: string;
  savedAt: string;
  savedWith: IfccProgram;
  project: IfccProject;
  models: IfccModel[];
  tests: IfccTest[];
  results: IfccResult[];
  topics: IfccTopics[];
  documents: IfccDocument[];
  files: IfccFile[];
}

// ------------------------------------------------------------------------------------------------- results of an IDS check

export type IfccValue = string | number | boolean | string[];
export type IfccReason = 'missing' | 'empty' | 'wrong-value' | 'wrong-type' | 'not-allowed' | 'other';
export type IfccElementStatus = 'pass' | 'fail' | 'untested' | 'unknown';
export type IfccSpecificationStatus = 'pass' | 'fail' | 'not-applicable' | 'unknown';

export type IfccRequirementKind = 'property' | 'attribute' | 'entity' | 'classification' | 'material' | 'part-of';

/** What a value must be, as the IDS file says it (its restriction), so a failure reads without the IDS. The IDS file is what counts. */
export interface IfccAllowed {
  values?: string[];
  pattern?: string;
  min?: number;
  max?: number;
  above?: number;
  below?: number;
  length?: number;
  minLength?: number;
  maxLength?: number;
}

export interface IfccRequirement {
  /** Its place in the specification, from 1. */
  id: number;
  kind: IfccRequirementKind;
  /** The property set, for a property. */
  group?: string;
  name: string;
  use: 'required' | 'optional' | 'prohibited';
  allowed?: IfccAllowed;
  /** The IFC data type asked for, such as IFCLABEL. */
  dataType?: string;
}

export interface IfccSpecification {
  /** Its place in the test, from 1. */
  id: number;
  name: string;
  identifier?: string;
  description?: string;
  /** It only warns: what it finds is in `warnings` and changes no status. */
  severity?: 'warning';
  status: IfccSpecificationStatus;
  applicable: number;
  passed: number;
  failed: number;
  requirements: IfccRequirement[];
}

export interface IfccFailure {
  specification: number;
  /** Missing when the element should not be there at all. */
  requirement?: number;
  reason: IfccReason;
  /** What the model holds, when it holds something. */
  value?: IfccValue;
  /** The SI unit of a measure, in ASCII: m, m2, m3, kg, W/(m2.K). */
  unit?: string;
}

/** An element by its GlobalId, and by its number in the IFC file (#123) where the GlobalId is missing or not its own. */
export interface IfccElementKey { globalId?: string; stepId?: number }

export interface IfccElement extends IfccElementKey {
  class: string;
  name?: string;
  storey?: string;
  status: IfccElementStatus;
  /** Not one of the model's elements, though a test reads it (a type, a storey, the project): in no count. */
  outside?: true;
  /** The specifications it met, did not meet, and has no answer for. */
  passed?: number[];
  failed?: IfccFailure[];
  unknown?: number[];
  /** What it did not meet of specifications that only warn. */
  warnings?: IfccFailure[];
}

/** A person's own word on a result. It changes no status. */
export interface IfccMark {
  globalId: string;
  /** What the mark is on: a requirement's kind, or the element itself. */
  kind: IfccRequirementKind | 'element';
  group?: string;
  name: string;
  mark: 'issue' | 'not-an-issue';
  note?: string;
  by?: string;
  at?: string;
}

export interface IfccIdsResults {
  format: 'ifcc-results';
  version: string;
  kind: 'ids';
  test: string;
  model: string;
  summary: IfccIdsSummary;
  specifications: IfccSpecification[];
  elements: IfccElement[];
  marks?: IfccMark[];
}

// ------------------------------------------------------------------------------------------------- results of a clash check

/** x, y, z in metres in the coordinate system the models share, z up. */
export type IfccPoint = [number, number, number];
export type IfccClashType = 'hard' | 'clearance' | 'duplicate';

export interface IfccClashSide extends IfccElementKey { model: string; class: string; name?: string; storey?: string }
export interface IfccClash {
  id: number;
  type: IfccClashType;
  a: IfccClashSide;
  b: IfccClashSide;
  /** Metres: below 0 an overlap, above 0 a gap. */
  distance: number;
  /** Missing when the program does not know where the models' shared origin is. */
  point?: IfccPoint;
}
export interface IfccClashIssue {
  id: string;
  type: IfccClashType;
  priority: 'critical' | 'major' | 'normal' | 'minor';
  status: 'open' | 'in-progress' | 'on-hold' | 'closed' | 'not-an-issue';
  clashes: number[];
  point?: IfccPoint;
  /** The GUID of its BCF topic. */
  topic?: string;
  note?: string;
}
export interface IfccClashResults {
  format: 'ifcc-results';
  version: string;
  kind: 'clash';
  test: string;
  models: string[];
  summary: IfccClashSummary;
  clashes: IfccClash[];
  issues: IfccClashIssue[];
}
export type IfccResults = IfccIdsResults | IfccClashResults;

// ------------------------------------------------------------------------------------------------- corrected values

export interface IfccEdit {
  model: string;
  globalId: string;
  set: string;
  property: string;
  /** null: no value there. */
  before: string | number | boolean | null;
  after: string | number | boolean | null;
  by?: string;
  at?: string;
}
export interface IfccEdits { format: 'ifcc-edits'; version: string; edits: IfccEdit[] }
