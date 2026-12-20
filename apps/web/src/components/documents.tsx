'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { messageFor } from '../lib/messages';
import { problemOf, send } from '../lib/request';
import { Icon, Mascot } from './brand';

export interface OwnerDocument {
  id: string;
  title: string;
  status: 'uploaded' | 'processing' | 'ready' | 'failed';
  failure: string | null;
  pageCount: number | null;
}

const PILLS = {
  uploaded: ['Waiting', 'pill waiting'],
  processing: ['Reading', 'pill waiting'],
  ready: ['Ready', 'pill'],
  failed: ['Failed', 'pill failed'],
} as const;

function detailsOf({ status, failure, pageCount }: OwnerDocument) {
  if (status === 'ready') return pageCount === 1 ? '1 page' : `${pageCount ?? 0} pages`;
  return status === 'failed' ? messageFor(failure) : 'This can take a minute';
}

export function Documents({ canUpload }: { canUpload: boolean }) {
  const [documents, setDocuments] = useState<OwnerDocument[] | null>(null);
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    const work = send<{ documents: OwnerDocument[] }>('GET', '/documents');
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else setDocuments((await work).documents ?? []);
  }, []);

  const waiting = documents?.some(({ status }) => status === 'uploaded' || status === 'processing');
  useEffect(() => {
    void load();
    if (!waiting) return;
    const timer = setInterval(() => void load(), 3_000);
    return () => {
      clearInterval(timer);
    };
  }, [load, waiting]);

  async function upload(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('file');
    if (!(file instanceof File) || file.size === 0) return;
    setUploading(true);
    const problem = await problemOf(send('POST', '/documents', file));
    setMessage(problem);
    if (!problem) form.reset();
    await load();
    setUploading(false);
  }

  // If the second factor is older than 10 minutes, Clerk asks for it and sends this again.
  const sendDelete = useReverification((id: string) => send('DELETE', `/documents/${id}`));

  async function remove({ id, title }: OwnerDocument) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    setMessage(await problemOf(sendDelete(id)));
    await load();
  }

  return (
    <div className="cards">
      {canUpload && (
        <form className="drop" onSubmit={(event) => void upload(event)}>
          <Mascot size={72} />
          <h2>
            <label htmlFor="file">Feed me a PDF</label>
          </h2>
          <p className="muted">Up to 8 MB and 200 pages</p>
          <input id="file" name="file" type="file" accept="application/pdf" required />
          <button disabled={uploading}>{uploading ? 'Uploading' : 'Upload'}</button>
        </form>
      )}
      <p role="status" className="message">
        {message}
      </p>
      {documents?.length === 0 && <p className="muted">No files yet.</p>}
      {documents && documents.length > 0 && (
        <section className="card" aria-labelledby="files-title">
          <h2 id="files-title">{documents.length} of 20 files</h2>
          <ul className="list">
            {documents.map((item) => {
              const [text, style] = PILLS[item.status];
              return (
                <li key={item.id} className="column">
                  <div className="row">
                    <Icon name="files" size={28} />
                    <div className="grow">
                      <strong>{item.title}</strong>
                      <div className="muted">{detailsOf(item)}</div>
                    </div>
                    <span className={style}>{text}</span>
                    <button
                      className="quiet"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => void remove(item)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
