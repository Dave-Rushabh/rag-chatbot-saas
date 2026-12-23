'use client';

import { useState } from 'react';
import { LANGUAGES, type Language } from '../../../../packages/shared/src/languages';
import { textColorOn } from '../../../widget/src/frame/color';
import { TEXTS } from '../../../widget/src/frame/texts';
import { Icon } from './brand';

export interface PreviewLook {
  name: string;
  color: string;
  greeting: string;
  languages: Language[];
  /** A picture the owner picked but has not uploaded yet, as a data: address. */
  logo: string | null;
  hasLogo: boolean;
}

/**
 * A copy of the chat window as visitors see it, drawn here from the unsaved form. It looks like
 * the real widget, but it sends nothing: the real one runs only on verified websites.
 */
export function ChatPreview({ look }: { look: PreviewLook }) {
  const [language, setLanguage] = useState<Language>('en');
  const shown = look.languages.includes(language) ? language : 'en';
  const text = TEXTS[shown];
  const brand = { background: look.color, color: textColorOn(look.color) };
  const greeting = shown === 'en' ? look.greeting : text.greeting;

  return (
    <figure className="chat-preview" aria-label="Preview of your chat window">
      <div className="window" lang={shown} dir={LANGUAGES[shown].rightToLeft ? 'rtl' : 'ltr'}>
        <div className="bar" style={brand}>
          {look.logo ? (
            <img src={look.logo} alt="" />
          ) : (
            look.hasLogo && <span className="logo-spot">Logo</span>
          )}
          <strong dir="auto">{look.name || 'Your chat'}</strong>
          {look.languages.length > 0 && (
            <select
              aria-label="Preview language"
              value={shown}
              style={brand}
              onChange={(event) => {
                setLanguage(event.currentTarget.value as Language);
              }}
            >
              {(['en', ...look.languages] as const).map((code) => (
                <option key={code} value={code}>
                  {LANGUAGES[code].own}
                </option>
              ))}
            </select>
          )}
          <span>{text.close}</span>
        </div>
        <div className="log">
          <p className="bot" dir="auto">
            {greeting || ' '}
          </p>
          {shown === 'en' && (
            <>
              <p className="visitor" style={brand}>
                When are you open on Sunday?
              </p>
              <p className="bot">On Sunday we are open from 11:00 to 16:00.</p>
              <p className="cite">Source: Handbook, page 1</p>
            </>
          )}
        </div>
        <div className="ask">
          <span>{text.question}</span>
          <span style={brand}>{text.send}</span>
        </div>
        <p className="note">{text.note}</p>
      </div>
      <span className="launcher" style={brand} aria-hidden="true">
        <Icon name="ask" size={28} />
      </span>
      <figcaption className="muted">
        Live preview. It changes as you type, before you save.
      </figcaption>
    </figure>
  );
}
