// The .ifcc file format: SPEC.md describes it, ../schema holds its JSON schemas, and this is its reader and writer. No dependency.
export * from './errors';
export * from './format';
export { checkContents, checkEdits, checkResults } from './check';
export { idFrom, isSafeId, isSafePath } from './names';
export { openIfcc, type IfccReader, type IfccReadOptions } from './read';
export { readmeOf, SPEC_URL } from './readme';
export { sha256Of, writeIfcc, type IfccData, type IfccInput, type IfccResultInput } from './write';
export { lockedPart, lockedZip, type LockedPart } from './zip';
