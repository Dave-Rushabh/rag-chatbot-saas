import type { ReactNode } from 'react';
import { Logo, Mascot } from './brand';

/** Around Clerk's own forms and around short messages. */
export function SignInFrame({ children }: { children: ReactNode }) {
  return (
    <main className="sign-in">
      <a className="home-link" href="/" aria-label="Plugsy start page">
        <Logo />
      </a>
      <Mascot size={112} />
      {children}
    </main>
  );
}
