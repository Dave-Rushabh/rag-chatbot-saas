export const DOCUMENT_QUEUE = 'documents';

/** Written only by the API, after it has checked the owner. */
export interface DocumentJob {
  ownerId: string;
  versionId: string;
}

export type DocumentFailure =
  | 'unreadable'
  | 'encrypted'
  | 'too_many_pages'
  | 'too_much_text'
  | 'no_text'
  | 'too_slow'
  | 'internal';
