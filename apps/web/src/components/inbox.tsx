'use client';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { problemOf, send } from '../lib/request';

interface Reply {
  id: string;
  question: string;
  answer: string | null;
}
interface InboxInfo {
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
  const replies = (title: string, empty: string, items: Reply[]) => (
    <>
      <h3>{title}</h3>
      {items.length === 0 && <p className="muted">{empty}</p>}
      <ul className="list">
        {items.map((reply) => (
          <li key={reply.id} className="column">
            <p>
              <strong>{reply.question}</strong>
            </p>
            {reply.answer && <p>The bot said: {reply.answer}</p>}
            <form
              onSubmit={(event) => {
                answer(event, reply.id);
              }}
            >
              <label htmlFor={`answer-${reply.id}`}>The right answer</label>
              <textarea
                id={`answer-${reply.id}`}
                name="answer"
                rows={2}
                required
                maxLength={1000}
              />
              <div className="row">
                <button>Save answer</button>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => void run('DELETE', `replies/${reply.id}`, 'Closed.')}
                >
                  Close without answer
                </button>
              </div>
            </form>
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <section aria-labelledby="inbox-title">
      <h2 id="inbox-title">Inbox</h2>
      <p className="muted">Questions and messages are deleted after 30 days.</p>
      <p role="status" className="message">
        {message}
      </p>
      {inbox.blocked.length > 0 && (
        <>
          <h3>Someone tried your chat on another website</h3>
          <p>
            The chat was blocked there and used no credits. If the website is yours, add it under
            Your websites.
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
        </>
      )}
      {replies('Questions without an answer', 'None.', inbox.unanswered)}
      {replies('Answers that did not help', 'None.', inbox.unhelpful)}

      <h3>Messages from visitors</h3>
      {inbox.messages.length === 0 && <p className="muted">None.</p>}
      <ul className="list">
        {inbox.messages.map(({ id, email, message: text }) => (
          <li key={id}>
            <div>
              <strong>{email}</strong>
              <p>{text}</p>
            </div>
            <button
              className="quiet"
              aria-label={`Delete the message from ${email}`}
              onClick={() => void run('DELETE', `messages/${id}`, 'Deleted.')}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>

      {inbox.ownAnswers.length > 0 && (
        <>
          <h3>Answers you wrote</h3>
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
        </>
      )}
    </section>
  );
}
