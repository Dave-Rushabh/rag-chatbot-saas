/**
 * Passes a signed message from another service to the API without reading it. There is no
 * sign-in here: the API checks the signature, which covers the exact bytes of the body.
 */
export async function forwardWebhook(
  request: Request,
  path: '/webhooks/clerk' | '/webhooks/razorpay',
  required: string[],
): Promise<Response> {
  const headers = new Headers({ 'content-type': 'application/json' });
  for (const name of [...required, 'content-length']) {
    const value = request.headers.get(name);
    if (!value) return new Response(null, { status: 400 });
    headers.set(name, value);
  }
  try {
    const response = await fetch(new URL(path, process.env['API_URL']), {
      method: 'POST',
      headers,
      body: request.body,
      duplex: 'half',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    } as RequestInit);
    return new Response(null, { status: response.status });
  } catch {
    return new Response(null, { status: 502 }); // the sender tries again later
  }
}
