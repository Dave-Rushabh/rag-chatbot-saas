'use client';

import { UserButton } from '@clerk/nextjs';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Ask } from './ask';
import { Icon, Logo, type IconName } from './brand';
import { Credits } from './credits';
import { Documents } from './documents';
import { Home } from './home';
import { Inbox } from './inbox';
import { Widget, type WidgetInfo } from './widget';

const TABS: { id: IconName; name: string; title: string }[] = [
  { id: 'home', name: 'Home', title: 'Home' },
  { id: 'files', name: 'Files', title: 'Files' },
  { id: 'ask', name: 'Ask', title: 'Try your bot' },
  { id: 'inbox', name: 'Inbox', title: 'Inbox' },
  { id: 'website', name: 'Website', title: 'Your website' },
];

/** The open tab is the part of the address after "#", so links and the back button work. */
function useTab(): string {
  const hash = useSyncExternalStore(
    (changed) => {
      window.addEventListener('hashchange', changed);
      return () => {
        window.removeEventListener('hashchange', changed);
      };
    },
    () => window.location.hash.slice(1),
    () => '',
  );
  return hash === 'credits' || TABS.some(({ id }) => id === hash) ? hash : 'home';
}

export function Dashboard({ info, note }: { info: WidgetInfo; note: string }) {
  const tab = useTab();
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(tab);
  useEffect(() => {
    if (shown.current === tab) return;
    shown.current = tab;
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true }); // a screen reader says the new title
  }, [tab]);

  const title = TABS.find(({ id }) => id === tab)?.title ?? 'Credits';
  const current = tab === 'credits' ? 'home' : tab;
  return (
    <div className="shell">
      <nav className="tabs" aria-label="Main">
        <a className="home-link" href="#home" aria-label="Plugsy home">
          <Logo />
        </a>
        {TABS.map(({ id, name }) => (
          <a key={id} href={`#${id}`} aria-current={id === current ? 'page' : undefined}>
            <Icon name={id} />
            {name}
          </a>
        ))}
      </nav>
      <main className="panel">
        <header className="top">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          <UserButton />
        </header>
        {/* A tab loads its data when it opens, so it is always fresh. */}
        {tab === 'home' && <Home />}
        {tab === 'credits' && <Credits />}
        {tab === 'files' && <Documents canUpload />}
        {tab === 'inbox' && <Inbox />}
        {tab === 'website' && <Widget info={info} />}
        {/* Always there, so that the chat is kept while the owner looks at another tab. */}
        <div hidden={tab !== 'ask'}>
          <Ask note={note} />
        </div>
      </main>
    </div>
  );
}
