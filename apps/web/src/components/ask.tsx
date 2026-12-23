'use client';

import { useState, type SubmitEvent } from 'react';
import { LANGUAGE_CODES, LANGUAGES } from '../../../../packages/shared/src/languages';
import { problemOf, send } from '../lib/request';
import { Mascot } from './brand';

interface Reply {
  question: string;
  answer: string | null;
  /** What the search used. It differs from the question for a follow-up. */
  searchedFor: string;
  english: { question: string; answer: string | null };
  language: string;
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
    const language = new FormData(form).get('language');
    const history = chat
      .slice(-HISTORY_TURNS)
      .map(({ english }) => ({ ...english, answer: english.answer?.slice(0, 1000) ?? null }));
    setAsking(true);
    setMessage('');
    const work = send<Omit<Reply, 'question'>>('POST', '/questions', {
      question,
      language,
      history,
    });
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else {
      setChat([
        ...chat,
        {
          ...((await work) as Omit<Reply, 'question' | 'language'>),
          question,
          language: typeof language === 'string' ? language : 'en',
        },
      ]);
      (form.elements.namedItem('question') as HTMLInputElement).value = ''; // keeps the language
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
            <p className="bubble mine" dir="auto">
              {reply.question}
            </p>
            {reply.searchedFor !== reply.question && (
              <p className="muted">Searched for: {reply.searchedFor}</p>
            )}
            <div className="turn">
              <Mascot size={44} unsure={reply.answer === null} />
              <div className="bubble">
                <p dir="auto">
                  {reply.answer ?? "I don't know. I could not find this in your files."}
                </p>
                {reply.language !== 'en' &&
                  reply.answer !== null &&
                  reply.answer === reply.english.answer && (
                    <p className="muted">
                      The translation was not reliable, so the answer is in English. Visitors see
                      the same.
                    </p>
                  )}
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
        <label className="row start">
          Language
          <select name="language" defaultValue="en">
            {LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {LANGUAGES[code].name}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor="question">{chat.length > 0 ? 'Next question' : 'Question'}</label>
        <div className="row">
          <input id="question" name="question" dir="auto" required minLength={3} maxLength={500} />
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
