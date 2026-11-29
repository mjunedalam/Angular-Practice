import { HttpErrorResponse } from '@angular/common/http';

/** What the user is told when a stored attachment can't be read while submitting for approval. */
export function attachmentReadError(fileName: string, err: unknown): Error {
  const isMissing = err instanceof HttpErrorResponse && err.status === 404;
  return new Error(
    isMissing
      ? `Attachment "${fileName}" is missing from file storage. Delete it, attach it again, then submit.`
      : `Attachment "${fileName}" could not be read. Please try again.`,
  );
}
