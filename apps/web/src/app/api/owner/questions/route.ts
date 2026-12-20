import { forward } from '../../../../lib/forward';

// A small model without a graphics card can need more than a minute.
export const POST = (request: Request) =>
  forward(request, '/v1/questions', { headers: ['content-type'], timeoutMs: 180_000 });
