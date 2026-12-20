import { messageFor } from './messages';

interface Failure {
  error?: string;
}

/**
 * Sends one request from the browser to our own server. Returns the reply as an object. A
 * failure has "error" in it. The whole object is returned, because Clerk's hook looks in it for
 * the request to verify again.
 */
export async function send<T extends object>(
  method: string,
  path: string,
  body?: object | File,
): Promise<Partial<T> & Failure> {
  const isFile = body instanceof File;
  const response = await fetch(`/api/owner${path}`, {
    method,
    ...(body && {
      headers: isFile
        ? { 'content-type': body.type, 'x-file-name': encodeURIComponent(body.name) }
        : { 'content-type': 'application/json' },
      body: isFile ? body : JSON.stringify(body),
    }),
  });
  if (response.status === 204) return {};
  return (await response.json()) as Partial<T> & Failure;
}

/** Runs some work and returns a sentence for the person, or '' when it went well. */
export async function problemOf(work: Promise<Failure>): Promise<string> {
  try {
    const { error } = await work;
    return error ? messageFor(error) : '';
  } catch {
    return messageFor('unavailable');
  }
}
