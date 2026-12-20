'use client';

import { useState, type SubmitEvent } from 'react';
import { messageFor } from '../lib/messages';

interface Reply {
  question: string;
  answer: string | null;
  /** What the search used. It differs from the question for a follow-up. */
  searchedFor: string;
  sources: { title: string; page: number; text: string }[];
}

/** The API accepts this many earlier questions. */
const HISTORY_TURNS = 3;

export function Ask() {
  const [chat, setChat] = useState<Reply[]>([]);
  const [message, setMessage] = useState('');
  const [asking, setAsking] = useState(false);

  async function ask(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = new FormData(form).get('question');
    const question = typeof value === 'string' ? value : '';
    const history = chat
      .slice(-HISTORY_TURNS)
      .map((turn) => ({ question: turn.question, answer: turn.answer?.slice(0, 1000) ?? null }));
    setAsking(true);
    setMessage('');
    try {
      const response = await fetch('/api/owner/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question, history }),
      });
      const body = (await response.json()) as Omit<Reply, 'question'> & { error?: string };
      if (response.ok) {
        setChat([...chat, { ...body, question }]);
        form.reset();
      } else setMessage(messageFor(body.error));
    } catch {
      setMessage(messageFor('unavailable'));
    } finally {
      setAsking(false);
    }
  }

  return (
    <section aria-labelledby="ask-title">
      <header className="row">
        <h2 id="ask-title">Ask your documents</h2>
        {chat.length > 0 && (
          <button
            className="quiet"
            disabled={asking}
            onClick={() => {
              setChat([]);
            }}
          >
            New chat
          </button>
        )}
      </header>
      {/* React shows all of this as text, so code inside a document or answer cannot run. */}
      <div role="log">
        {chat.map((reply, index) => (
          <article className="answer" key={index}>
            <p className="muted">{reply.question}</p>
            {reply.searchedFor !== reply.question && (
              <p className="muted">Searched for: {reply.searchedFor}</p>
            )}
            <p>{reply.answer ?? "I don't know. I could not find this in your documents."}</p>
            {reply.sources.map((source, position) => (
              <details key={position}>
                <summary>
                  {source.title}, page {source.page}
                </summary>
                <p>{source.text}</p>
              </details>
            ))}
          </article>
        ))}
      </div>
      <form onSubmit={(event) => void ask(event)}>
        <label htmlFor="question">{chat.length > 0 ? 'Next question' : 'Question'}</label>
        <div className="row">
          <input id="question" name="question" required minLength={3} maxLength={500} />
          <button disabled={asking}>{asking ? 'Searching' : 'Ask'}</button>
        </div>
      </form>
      <div role="status">
        {asking && <p className="muted">This can take a minute on a small machine.</p>}
        {message && <p className="message">{message}</p>}
      </div>
    </section>
  );
}
