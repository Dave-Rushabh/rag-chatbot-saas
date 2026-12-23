'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { problemOf, send } from '../lib/request';
import {
  LANGUAGE_CODES,
  LANGUAGES,
  type Language,
} from '../../../../packages/shared/src/languages';
import { ChatPreview, type PreviewLook } from './chat-preview';

interface Bot {
  name: string;
  color: string;
  greeting: string;
  tone: string;
  dailyReplies: number;
  languages: Language[];
  hasLogo: boolean;
}
interface Site {
  id: string;
  origin: string;
  verified: boolean;
  proof: { file: string; record: string; value: string };
}
export interface Settings {
  bot: Bot;
  sites: Site[];
  keys: { id: string; publicKey: string }[];
}

/** Where the widget runs. It comes from the server's settings. */
export interface WidgetInfo {
  origin: string;
  version: string;
  integrity: string;
  demoOrigin: string | null;
}

const textOf = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export const scriptTag = ({ origin, version, integrity }: WidgetInfo, key: string) =>
  `<script src="${origin}/widget/${version}/loader.js" integrity="${integrity}" crossorigin="anonymous" data-bot="${key}" defer></script>`;

export function Widget({ info }: { info: WidgetInfo }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState('');
  // What the form holds now, before it is saved. The preview draws from it.
  const [draft, setDraft] = useState<Partial<PreviewLook>>({});
  // Websites and keys need a recent second factor. Clerk's hook asks for it when needed.
  const sendVerified = useReverification((method: string, path: string, body?: object) =>
    send(method, path, body),
  );

  const load = useCallback(async () => {
    const work = send<Settings>('GET', '/widget');
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else setSettings((await work) as Settings);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, shows what happened and loads the new state. */
  const run = async (work: Promise<{ error?: string }>, done: string) => {
    setMessage('');
    const problem = await problemOf(work);
    setMessage(problem || done);
    await load();
    return !problem;
  };

  if (!settings) return <p role="status">{message || 'Loading the chat settings'}</p>;
  const { bot, sites, keys } = settings;

  async function saveBot(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const changes = {
      name: textOf(form, 'name'),
      color: textOf(form, 'color'),
      greeting: textOf(form, 'greeting'),
      tone: textOf(form, 'tone'),
      dailyReplies: Number(textOf(form, 'dailyReplies')),
      languages: form.getAll('languages'),
    };
    await run(send('PUT', '/widget/bot', changes), 'Saved.');
  }

  async function saveLogo(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const logo = new FormData(form).get('logo');
    if (!(logo instanceof File) || logo.size === 0) return;
    if (await run(send('PUT', '/widget/logo', logo), 'Logo saved.')) form.reset();
  }

  function readDraft(form: HTMLFormElement) {
    const data = new FormData(form);
    setDraft((old) => ({
      ...old,
      name: textOf(data, 'name'),
      color: textOf(data, 'color'),
      greeting: textOf(data, 'greeting'),
      languages: LANGUAGE_CODES.filter((code) => data.getAll('languages').includes(code)),
    }));
  }

  /** Shows a picked logo in the preview. A data: address needs no change to the security policy. */
  function readLogo(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string')
        setDraft((old) => ({ ...old, logo: reader.result as string }));
    };
    reader.readAsDataURL(file);
  }

  const look: PreviewLook = {
    name: draft.name ?? bot.name,
    color: draft.color ?? bot.color,
    greeting: draft.greeting ?? bot.greeting,
    languages: draft.languages ?? bot.languages,
    logo: draft.logo ?? null,
    hasLogo: bot.hasLogo,
  };

  async function addSite(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const origin = textOf(new FormData(form), 'origin');
    if (await run(sendVerified('POST', '/widget/sites', { origin }), 'Website added.'))
      form.reset();
  }

  async function verify(site: Site) {
    setMessage('Looking for the proof');
    const work = send<{ verified: boolean }>('POST', `/widget/sites/${site.id}/verify`);
    const problem = await problemOf(work);
    const found = !problem && (await work).verified;
    await load();
    setMessage(
      problem ||
        (found
          ? 'The website is verified.'
          : 'The proof was not found. A new DNS record can need up to an hour.'),
    );
  }

  return (
    <div className="cards">
      <p role="status" className="message">
        {message}
      </p>

      <section className="card" aria-labelledby="look-title">
        <h2 id="look-title">1. Make it yours</h2>
        <div className="split">
          <ChatPreview look={look} />
          <div>
            <form
              className="stack"
              onInput={(event) => {
                readDraft(event.currentTarget);
              }}
              onSubmit={(event) => void saveBot(event)}
            >
              <label>
                Name
                <input name="name" defaultValue={bot.name} required maxLength={80} />
              </label>
              <label>
                First message
                <input name="greeting" defaultValue={bot.greeting} required maxLength={200} />
              </label>
              <label>
                Tone
                <select name="tone" defaultValue={bot.tone}>
                  <option value="friendly">Friendly</option>
                  <option value="formal">Formal</option>
                  <option value="brief">Brief</option>
                </select>
              </label>
              <label>
                Color
                <input name="color" type="color" defaultValue={bot.color} />
              </label>
              <fieldset>
                <legend>Languages</legend>
                <p className="muted">
                  The chat starts in English. Visitors can change to a language that you switch on.
                  The answers are translated by AI, and your files should be in English.
                </p>
                <div className="choices">
                  <label>
                    <input type="checkbox" checked disabled /> English
                  </label>
                  {LANGUAGE_CODES.filter((code) => code !== 'en').map((code) => (
                    <label key={code}>
                      <input
                        type="checkbox"
                        name="languages"
                        value={code}
                        defaultChecked={bot.languages.includes(code)}
                      />{' '}
                      {LANGUAGES[code].name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label>
                Most replies per day
                <input
                  name="dailyReplies"
                  type="number"
                  min={0}
                  max={10000}
                  defaultValue={bot.dailyReplies}
                  required
                />
              </label>
              <button>Save</button>
            </form>
            <form onSubmit={(event) => void saveLogo(event)}>
              <label htmlFor="logo">Logo: PNG, JPEG or WebP, up to 100 kB</label>
              <div className="row">
                <input
                  id="logo"
                  name="logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  required
                  onChange={(event) => {
                    readLogo(event.currentTarget.files?.[0]);
                  }}
                />
                <button>Upload logo</button>
              </div>
            </form>
            {bot.hasLogo && (
              <button
                className="quiet"
                onClick={() => void run(send('DELETE', '/widget/logo'), 'Logo removed.')}
              >
                Remove logo
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="sites-title">
        <h2 id="sites-title">2. Prove it is yours</h2>
        <p className="muted">The chat runs only on websites that you have proved are yours.</p>
        <form onSubmit={(event) => void addSite(event)}>
          <label htmlFor="origin">Website address</label>
          <div className="row">
            <input id="origin" name="origin" required placeholder="https://www.example.com" />
            <button>Add</button>
          </div>
        </form>
        <ul className="list">
          {sites.map((site) => (
            <li key={site.id} className="column">
              <div className="row">
                <strong className="grow">{site.origin}</strong>
                <span className={site.verified ? 'pill' : 'pill waiting'}>
                  {site.verified ? 'Verified' : 'Not verified yet'}
                </span>
                <button
                  className="quiet"
                  aria-label={`Remove ${site.origin}`}
                  onClick={() => {
                    if (window.confirm(`Remove ${site.origin}? The chat stops there at once.`)) {
                      void run(
                        sendVerified('DELETE', `/widget/sites/${site.id}`),
                        'Website removed.',
                      );
                    }
                  }}
                >
                  Remove
                </button>
              </div>
              {!site.verified && (
                <div>
                  <p>Do one of these two, then choose Check now:</p>
                  <p>
                    Put a text file at <code>{site.proof.file}</code>, or add a DNS record of type
                    TXT with the name <code>{site.proof.record}</code>. The content is:
                  </p>
                  <pre>{site.proof.value}</pre>
                  <button onClick={() => void verify(site)}>Check now</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card green" aria-labelledby="install-title">
        <h2 id="install-title">3. Plug it in</h2>
        {keys.length === 0 && <p>Create a key first. It tells the chat which bot to use.</p>}
        {keys.map(({ id, publicKey }) => (
          <div key={id} className="key">
            <p>Copy this line to the end of your page, before {'</body>'}:</p>
            <pre>{scriptTag(info, publicKey)}</pre>
            <div className="row start">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(scriptTag(info, publicKey)).then(
                    () => {
                      setMessage('Copied.');
                    },
                    () => {
                      setMessage('Copying did not work. Select the text and copy it.');
                    },
                  );
                }}
              >
                Copy the line
              </button>
              {info.demoOrigin && (
                <a href={`${info.demoOrigin}/?key=${publicKey}`} target="_blank" rel="noreferrer">
                  Open the demo shop with this key
                </a>
              )}
              <button
                className="quiet"
                onClick={() => {
                  if (
                    window.confirm('Cancel this key? Every website that uses it loses the chat.')
                  ) {
                    void run(sendVerified('DELETE', `/widget/keys/${id}`), 'Key cancelled.');
                  }
                }}
              >
                Cancel key
              </button>
            </div>
          </div>
        ))}
        <button
          className={keys.length > 0 ? 'quiet' : ''}
          onClick={() => void run(sendVerified('POST', '/widget/keys'), 'Key created.')}
        >
          {keys.length > 0 ? 'Create a new key' : 'Create key'}
        </button>
        {keys.length > 0 && (
          <p className="muted">
            To replace a key: create a new one, change the line on your website, then cancel the old
            key.
          </p>
        )}
        <p>If your website has a content security policy, add these two sources to it:</p>
        <pre>{`script-src ${info.origin}\nframe-src ${info.origin}`}</pre>
      </section>
    </div>
  );
}
