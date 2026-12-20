import { ClerkProvider } from '@clerk/nextjs';
import type { ReactNode } from 'react';

/** Clerk is loaded only for owner pages. The public page and the widget never load it. */
export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <ClerkProvider
      dynamic
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/dashboard"
      signUpFallbackRedirectUrl="/dashboard"
      appearance={{ variables: { colorPrimary: '#161616', borderRadius: '0.75rem' } }}
      taskUrls={{ 'setup-mfa': '/session-tasks/setup-mfa' }}
    >
      {children}
    </ClerkProvider>
  );
}
