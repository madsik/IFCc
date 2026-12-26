/** Entry names (SPEC.md 1.5): ASCII letters, digits, - _ . and /, relative, no empty, . or .. part. */
const PART = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const NAME_MAX = 240;

export const isSafePath = (path: string): boolean =>
  path.length <= NAME_MAX && path.split('/').every((part) => PART.test(part) && !part.endsWith('.'));

/** An id: one part of an entry name. */
export const isSafeId = (id: string): boolean => !id.includes('/') && isSafePath(id);

/**
 * An id made from any name, for a file the person named in their own language: 'Ēka A (2).ifc' gives 'Eka-A-2'. `taken` holds the ids
 * used so far, compared without case; the new one is added to it.
 */
export function idFrom(name: string, taken: Set<string>, fallback = 'file'): string {
  const base = name.replace(/\.[A-Za-z0-9]{1,6}$/, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80).replace(/[-.]+$/, '') || fallback;
  let id = base;
  for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base}-${n}`;
  taken.add(id.toLowerCase());
  return id;
}
