import { forward } from '../../../../../lib/forward';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return Response.json({ error: 'not_found' }, { status: 404 });
  return forward(request, `/v1/documents/${id}`, { verifyAgain: true });
}
