/**
 * Passes messages from Clerk to the API without reading them. There is no sign-in here: the
 * API checks the signature, which covers the exact bytes of the body.
 */
export async function POST(request: Request) {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const name of ['svix-id', 'svix-timestamp', 'svix-signature', 'content-length']) {
    const value = request.headers.get(name);
    if (!value) return new Response(null, { status: 400 });
    headers.set(name, value);
  }
  try {
    const response = await fetch(new URL('/webhooks/clerk', process.env['API_URL']), {
      method: 'POST',
      headers,
      body: request.body,
      duplex: 'half',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    } as RequestInit);
    return new Response(null, { status: response.status });
  } catch {
    return new Response(null, { status: 502 }); // Clerk tries again later
  }
}
