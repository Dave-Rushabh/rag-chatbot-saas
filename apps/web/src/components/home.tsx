'use client';

import { useEffect, useState } from 'react';
import { problemOf, send } from '../lib/request';
import type { CreditsInfo } from './credits';
import type { OwnerDocument } from './documents';
import type { InboxInfo } from './inbox';
import { CreditsCard } from './credits-card';
import type { Settings } from './widget';

interface Everything {
  credits: CreditsInfo;
  documents: OwnerDocument[];
  inbox: InboxInfo;
  settings: Settings;
}

const count = (amount: number, one: string, many: string) =>
  amount === 1 ? `1 ${one}` : `${amount} ${many}`;

/** What needs the owner now, in the order of importance. */
function todosOf({ documents, inbox }: Everything) {
  const failed = documents.filter(({ status }) => status === 'failed').length;
  return [
    {
      amount: inbox.blocked.length,
      text: count(inbox.blocked.length, 'website copied your chat', 'websites copied your chat'),
      more: 'It was blocked there',
      href: '#inbox',
    },
    {
      amount: inbox.messages.length,
      text: count(inbox.messages.length, 'message from a visitor', 'messages from visitors'),
      more: 'They left an email address',
      href: '#inbox',
    },
    {
      amount: inbox.unanswered.length,
      text: count(
        inbox.unanswered.length,
        'question without an answer',
        'questions without answers',
      ),
      more: 'Answer once, and Plugsy uses it next time',
      href: '#inbox',
    },
    {
      amount: inbox.unhelpful.length,
      text: count(inbox.unhelpful.length, 'answer did not help', 'answers did not help'),
      more: 'Write the right answer',
      href: '#inbox',
    },
    {
      amount: failed,
      text: count(failed, 'file could not be read', 'files could not be read'),
      more: 'See why',
      href: '#files',
    },
  ].filter(({ amount }) => amount > 0);
}

export function Home() {
  const [all, setAll] = useState<Everything | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let open = true;
    const load = async () => {
      const credits = send<CreditsInfo>('GET', '/credits');
      const documents = send<{ documents: OwnerDocument[] }>('GET', '/documents');
      const inbox = send<InboxInfo>('GET', '/inbox');
      const settings = send<Settings>('GET', '/widget');
      const problems = await Promise.all([credits, documents, inbox, settings].map(problemOf));
      if (!open) return;
      const problem = problems.find(Boolean);
      if (problem) {
        setMessage(problem);
        return;
      }
      setAll({
        credits: (await credits) as CreditsInfo,
        documents: (await documents).documents ?? [],
        inbox: (await inbox) as InboxInfo,
        settings: (await settings) as Settings,
      });
    };
    void load();
    return () => {
      open = false;
    };
  }, []);

  if (!all) return <p role="status">{message || 'Loading'}</p>;
  const { credits, documents, settings } = all;
  const ready = documents.filter(({ status }) => status === 'ready').length;
  const verified = settings.sites.filter((site) => site.verified);
  const steps = [
    { done: ready > 0, text: 'Feed it a PDF', href: '#files' },
    { done: verified.length > 0, text: 'Prove that the website is yours', href: '#website' },
    { done: settings.keys.length > 0, text: 'Create a key and paste one line', href: '#website' },
  ];
  const todos = todosOf(all);

  return (
    <div className="cards">
      <CreditsCard info={credits} buyLink />
      {steps.some(({ done }) => !done) && (
        <section className="card" aria-labelledby="start-title">
          <h2 id="start-title">Go live in three steps</h2>
          <ol className="steps">
            {steps.map(({ done, text, href }, index) => (
              <li key={text}>
                <span className={done ? 'number done' : 'number'}>{done ? '✓' : index + 1}</span>
                {done ? <span>{text}: done</span> : <a href={href}>{text}</a>}
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="card" aria-labelledby="todo-title">
        <h2 id="todo-title">Needs you</h2>
        {todos.length === 0 && <p className="muted">Nothing now.</p>}
        <ul className="list">
          {todos.map(({ text, more, href }) => (
            <li key={text}>
              <div>
                <strong>{text}</strong>
                <div className="muted">{more}</div>
              </div>
              <a href={href} aria-label={`Open: ${text}`}>
                Open
              </a>
            </li>
          ))}
        </ul>
      </section>
      <section className="card" aria-labelledby="use-title">
        <h2 id="use-title">Use</h2>
        <dl>
          <dt>Credits used today</dt>
          <dd>{credits.usedToday}</dd>
          <dt>Credits used this month</dt>
          <dd>{credits.usedThisMonth}</dd>
          <dt>Files ready</dt>
          <dd>{ready}</dd>
          <dt>Verified websites</dt>
          <dd>{verified.length}</dd>
        </dl>
      </section>
    </div>
  );
}
