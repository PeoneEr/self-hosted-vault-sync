/**
 * Thrown when an HTTP endpoint responds with a non-2xx status code, carrying
 * the numeric status so callers can distinguish 404 from transient failures.
 */
export class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = 'HttpError';
  }
}

export function isNotFoundError(e: unknown): boolean {
  return e instanceof HttpError && e.status === 404;
}

/** Renders any thrown value as a display string, for user-facing Notices and error messages. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
