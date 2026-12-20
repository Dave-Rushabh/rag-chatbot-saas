import { auth, reverificationErrorResponse } from '@clerk/nextjs/server';

const reply = (status: number, error: string) => Response.json({ error }, { status });

/**
 * Passes one fixed kind of request from the dashboard to the API, with the owner's token.
 * The browser never gets the API's address. The API checks the token and all input again.
 */
export async function forward(
  request: Request,
  path: string,
  options: { headers?: string[]; timeoutMs?: number; verifyAgain?: boolean } = {},
): Promise<Response> {
  // Browsers set this header themselves, so another website cannot send a request in the
  // owner's name (request forgery).
  if (request.headers.get('sec-fetch-site') !== 'same-origin') return reply(403, 'wrong_origin');

  const { isAuthenticated, getToken, has } = await auth();
  const token = isAuthenticated ? await getToken() : null;
  if (!token) return reply(401, 'not_signed_in');
  // Clerk's hook in the browser sees this reply, asks for the code and tries again.
  if (options.verifyAgain && !has({ reverification: 'strict' })) {
    return reverificationErrorResponse('strict');
  }

  const headers = new Headers({ Authorization: `Bearer ${token}` });
  for (const name of options.headers ?? []) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  try {
    const response = await fetch(new URL(path, process.env['API_URL']), {
      method: request.method,
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      // "duplex" lets Node.js send the file on while it is still arriving.
      ...(request.body ? { body: request.body, duplex: 'half' } : {}),
    });
    if (response.status === 204) return new Response(null, { status: 204 });
    return Response.json(await response.json(), { status: response.status });
  } catch {
    return reply(502, 'unavailable');
  }
}
