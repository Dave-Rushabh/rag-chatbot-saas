import { forward } from '../../../../lib/forward';

export const GET = (request: Request) => forward(request, '/v1/documents');

export const POST = (request: Request) =>
  forward(request, '/v1/documents', {
    headers: ['content-type', 'content-length', 'x-file-name'],
    timeoutMs: 60_000,
  });
