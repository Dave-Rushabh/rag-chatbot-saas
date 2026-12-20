'use client';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { LANGUAGES, type Language } from '../../../../packages/shared/src/languages';
import { problemOf, send } from '../lib/request';

interface Reply {
  id: string;
  question: string;
  answer: string | null;
  language: Language;
  originalQuestion: string | null;
}
export interface InboxInfo {
  unanswered: Reply[];
  unhelpful: Reply[];
  messages: { id: string; email: string; message: string }[];
  ownAnswers: { id: string; question: string; answer: string }[];
  blocked: { id: string; origin: string; tries: number; lastSeen: string }[];
}

/** Everything here was written by strangers. React shows it as text only. */
export function Inbox() {
  const [inbox, setInbox] = useState<InboxInfo | null>(null);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const work = send<InboxInfo>('GET', '/inbox');
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else setInbox((await work) as InboxInfo);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!inbox) return <p role="status">{message || 'Loading the inbox'}</p>;

  const run = async (method: string, path: string, done: string, body?: object) => {
    const problem = await problemOf(send(method, `/inbox/${path}`, body));
    setMessage(problem || done);
    await load();
  };
  function answer(event: SubmitEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get('answer');
    void run('POST', `replies/${id}/answer`, 'Saved. The bot uses your answer from now on.', {
      answer: typeof text === 'string' ? text : '',
    });
  }
  const nothing =
    inbox.blocked.length + inbox.messages.length + inbox.unanswered.length + inbox.unhelpful.length;
  const replies = (pill: string, items: Reply[]) =>
    items.map((reply) => (
      <article key={reply.id} className="card">
        <span className="pill failed">{pill}</span>
        <h2>{reply.question}</h2>
        {reply.originalQuestion && (
          <p className="muted">
            Asked in {LANGUAGES[reply.language].name}:{' '}
            <bdi lang={reply.language}>{reply.originalQuestion}</bdi>
          </p>
        )}
        {reply.answer && <p>Plugsy said: {reply.answer}</p>}
        <form
          onSubmit={(event) => {
            answer(event, reply.id);
          }}
        >
          <label htmlFor={`answer-${reply.id}`}>The right answer</label>
          <textarea id={`answer-${reply.id}`} name="answer" rows={2} required maxLength={1000} />
          <div className="row start">
            <button className="green">Teach Plugsy</button>
            <button
              type="button"
              className="quiet"
              aria-label={`Close without an answer: ${reply.question}`}
              onClick={() => void run('DELETE', `replies/${reply.id}`, 'Closed.')}
            >
              Close
            </button>
          </div>
        </form>
      </article>
    ));

  return (
    <div className="cards">
      <p role="status" className="message">
        {message}
      </p>
      {nothing === 0 && <p>Nothing needs you now.</p>}
      {inbox.blocked.length > 0 && (
        <section className="card" aria-labelledby="blocked-title">
          <span className="pill failed">Copied tag</span>
          <h2 id="blocked-title">Someone tried your chat on another website</h2>
          <p>
            The chat was blocked there and used no credits. If the website is yours, add it under{' '}
            <a href="#website">Website</a>.
          </p>
          <ul className="list">
            {inbox.blocked.map(({ id, origin, tries, lastSeen }) => (
              <li key={id}>
                <div>
                  <strong>{origin}</strong>
                  <p className="muted">
                    {tries === 1 ? 'Blocked once' : `Blocked ${tries} times`}, last on{' '}
                    {new Date(lastSeen).toLocaleString()}
                  </p>
                </div>
                <button
                  className="quiet"
                  aria-label={`Hide ${origin}`}
                  onClick={() =>
                    void run('DELETE', `blocked/${id}`, 'Hidden. It comes back if it tries again.')
                  }
                >
                  Hide
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {inbox.messages.map(({ id, email, message: text }) => (
        <article key={id} className="card">
          <span className="pill">Message</span>
          <h2>{email}</h2>
          <p>{text}</p>
          <button
            className="quiet"
            aria-label={`Delete the message from ${email}`}
            onClick={() => void run('DELETE', `messages/${id}`, 'Deleted.')}
          >
            Delete
          </button>
        </article>
      ))}
      {inbox.unanswered.length + inbox.unhelpful.length > 0 && (
        <p>When Plugsy is stuck, you answer once. It uses your words next time.</p>
      )}
      {replies('No answer', inbox.unanswered)}
      {replies('Did not help', inbox.unhelpful)}

      {inbox.ownAnswers.length > 0 && (
        <section className="card" aria-labelledby="own-title">
          <h2 id="own-title">Answers you wrote</h2>
          <ul className="list">
            {inbox.ownAnswers.map((own) => (
              <li key={own.id}>
                <div>
                  <strong>{own.question}</strong>
                  <p>{own.answer}</p>
                </div>
                <button
                  className="quiet"
                  aria-label={`Delete your answer to ${own.question}`}
                  onClick={() => void run('DELETE', `answers/${own.id}`, 'Deleted.')}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="muted">Questions and messages are deleted after 30 days.</p>
    </div>
  );
}
