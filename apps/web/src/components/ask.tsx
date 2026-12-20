'use client';

import { useState, type SubmitEvent } from 'react';
import { problemOf, send } from '../lib/request';
import { Mascot } from './brand';

interface Reply {
  question: string;
  answer: string | null;
  /** What the search used. It differs from the question for a follow-up. */
  searchedFor: string;
  sources: { title: string; page: number; text: string }[];
}

/** The API accepts this many earlier questions. */
const HISTORY_TURNS = 3;

export function Ask({ note }: { note: string }) {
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
    const work = send<Omit<Reply, 'question'>>('POST', '/questions', { question, history });
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else {
      setChat([...chat, { ...((await work) as Omit<Reply, 'question'>), question }]);
      form.reset();
    }
    setAsking(false);
  }

  return (
    <section className="cards" aria-label="Chat with your bot">
      <div className="row">
        <p className="muted">Test it like a visitor would. Your own questions are free.</p>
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
      </div>
      {/* React shows all of this as text, so code inside a document or answer cannot run. */}
      <div role="log" className="cards">
        {chat.map((reply, index) => (
          <article className="chat" key={index}>
            <p className="bubble mine">{reply.question}</p>
            {reply.searchedFor !== reply.question && (
              <p className="muted">Searched for: {reply.searchedFor}</p>
            )}
            <div className="turn">
              <Mascot size={44} unsure={reply.answer === null} />
              <div className="bubble">
                <p>{reply.answer ?? "I don't know. I could not find this in your files."}</p>
                {reply.sources.map((source, position) => (
                  <details key={position}>
                    <summary>
                      {source.title}
                      {source.page > 0 && `, page ${source.page}`}
                    </summary>
                    <p>{source.text}</p>
                  </details>
                ))}
              </div>
            </div>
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
      <p className="muted">{note}</p>
    </section>
  );
}
