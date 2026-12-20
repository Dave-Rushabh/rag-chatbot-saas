import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Plugsy: your website talks back',
  description: 'A portfolio project: a website chatbot that answers from your own documents.',
};

// Rendered for each request, so the security policy can use a new nonce every time.
export const dynamic = 'force-dynamic';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
