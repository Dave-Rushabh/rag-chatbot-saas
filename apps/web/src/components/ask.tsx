'use client';

import { useState, type SubmitEvent } from 'react';
import { messageFor } from '../lib/messages';

interface Reply {
  question: string;
  answer: string | null;
  sources: { title: string; page: number; text: string }[];
}

export function Ask() {
  const [reply, setReply] = useState<Reply | null>(null);
  const [message, setMessage] = useState('');
  const [asking, setAsking] = useState(false);

  async function ask(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('question');
    const question = typeof value === 'string' ? value : '';
    setAsking(true);
    setMessage('');
    setReply(null);
    try {
      const response = await fetch('/api/owner/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const body = (await response.json()) as Omit<Reply, 'question'> & { error?: string };
      if (response.ok) setReply({ ...body, question });
      else setMessage(messageFor(body.error));
    } catch {
      setMessage(messageFor('unavailable'));
    } finally {
      setAsking(false);
    }
  }

  return (
    <section aria-labelledby="ask-title">
      <h2 id="ask-title">Ask your documents</h2>
      <form onSubmit={(event) => void ask(event)}>
        <label htmlFor="question">Question</label>
        <div className="row">
          <input id="question" name="question" required minLength={3} maxLength={500} />
          <button disabled={asking}>{asking ? 'Searching' : 'Ask'}</button>
        </div>
      </form>
      <div role="status">
        {asking && <p className="muted">This can take a minute on a small machine.</p>}
        {message && <p className="message">{message}</p>}
        {/* React shows all of this as text, so code inside a document or answer cannot run. */}
        {reply && (
          <article className="answer">
            <p className="muted">{reply.question}</p>
            <p>{reply.answer ?? "I don't know. I could not find this in your documents."}</p>
            {reply.sources.map((source, index) => (
              <details key={index}>
                <summary>
                  {source.title}, page {source.page}
                </summary>
                <p>{source.text}</p>
              </details>
            ))}
          </article>
        )}
      </div>
    </section>
  );
}
