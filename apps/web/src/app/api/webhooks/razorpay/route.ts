import { forwardWebhook } from '../../../../lib/forward-webhook';

export const POST = (request: Request) =>
  forwardWebhook(request, '/webhooks/razorpay', ['x-razorpay-signature', 'x-razorpay-event-id']);
