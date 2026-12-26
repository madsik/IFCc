/** Why a file is refused. The words for a person are the program's own; `detail` is for a log. */
export type IfccErrorCode =
  | 'not-a-zip' | 'encrypted' | 'unsupported-zip' | 'bad-name' | 'repeated-name' | 'too-large' | 'damaged'
  | 'not-ifcc' | 'other-version' | 'missing-file' | 'bad-contents';

export class IfccError extends Error {
  override name = 'IfccError';
  constructor(readonly code: IfccErrorCode, readonly detail = '') {
    super(detail ? `${code}: ${detail}` : code);
  }
}
