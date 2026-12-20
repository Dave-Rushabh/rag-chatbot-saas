import { forward } from '../../../../lib/forward';
import { findRule } from '../../../../lib/owner-routes';

/** Passes a request to the API, but only when it is in the list in lib/owner-routes.ts. */
function handle(request: Request) {
  const path = new URL(request.url).pathname.replace('/api/owner', '');
  const rule = findRule(request.method, path);
  if (!rule) return Response.json({ error: 'not_found' }, { status: 404 });
  return forward(request, `/v1${path}`, rule);
}

export { handle as DELETE, handle as GET, handle as POST, handle as PUT };
