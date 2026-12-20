import { forwardWebhook } from '../../../../lib/forward-webhook';

export const POST = (request: Request) =>
  forwardWebhook(request, '/webhooks/clerk', ['svix-id', 'svix-timestamp', 'svix-signature']);
