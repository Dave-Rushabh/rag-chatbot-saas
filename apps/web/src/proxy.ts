import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';

/**
 * Adds a strict content security policy with a new random nonce to every page, and reads
 * the Clerk session on owner pages.
 *
 * This is NOT the sign-in check. Each protected page checks sign-in itself, and the API
 * checks the token again. A mistake here cannot open a protected page.
 */
const ownerPages = clerkMiddleware(
  () => undefined,
  () => ({
    signInUrl: '/sign-in',
    signUpUrl: '/sign-up',
    authorizedParties: [process.env['APP_ORIGIN'] ?? ''],
    contentSecurityPolicy: {
      strict: true,
      directives: {
        'object-src': ["'none'"],
        'base-uri': ["'none'"],
        'frame-ancestors': ["'none'"],
      },
    },
  }),
);

/** The public page does not need Clerk, so its policy allows our own origin only. */
function publicPage(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  // Next.js reads the nonce from the request header and adds it to its own scripts.
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  return request.nextUrl.pathname === '/' ? publicPage(request) : ownerPages(request, event);
}

export const config = {
  // Everything except the health check, signed messages from Clerk, and built files.
  matcher: ['/((?!api/health|api/webhooks|_next/static|_next/image|favicon.ico).*)'],
};
