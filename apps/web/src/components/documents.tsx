'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { messageFor } from '../lib/messages';
import { problemOf, send } from '../lib/request';

interface OwnerDocument {
  id: string;
  title: string;
  status: 'uploaded' | 'processing' | 'ready' | 'failed';
  failure: string | null;
  pageCount: number | null;
}

function statusText({ status, failure, pageCount }: OwnerDocument) {
  if (status === 'ready')
    return pageCount === 1 ? 'Ready, 1 page' : `Ready, ${pageCount ?? 0} pages`;
  if (status === 'failed') return messageFor(failure);
  return status === 'uploaded' ? 'Waiting to be read' : 'Reading';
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
    <section aria-labelledby="documents-title">
      <h2 id="documents-title">Documents</h2>
      {canUpload && (
        <form onSubmit={(event) => void upload(event)}>
          <label htmlFor="file">Add a PDF, up to 8 MB</label>
          <div className="row">
            <input id="file" name="file" type="file" accept="application/pdf" required />
            <button disabled={uploading}>{uploading ? 'Uploading' : 'Upload'}</button>
          </div>
        </form>
      )}
      <p role="status" className="message">
        {message}
      </p>
      {documents?.length === 0 && <p className="muted">No documents yet.</p>}
      {documents && documents.length > 0 && (
        <ul className="list">
          {documents.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <div className="muted">{statusText(item)}</div>
              </div>
              <button
                className="quiet"
                aria-label={`Delete ${item.title}`}
                onClick={() => void remove(item)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
