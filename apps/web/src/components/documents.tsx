'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { messageFor } from '../lib/messages';

interface OwnerDocument {
  id: string;
  title: string;
  status: 'uploaded' | 'processing' | 'ready' | 'failed';
  failure: string | null;
  pageCount: number | null;
}

const errorFrom = async (response: Response) => {
  const body = (await response.json().catch(() => ({}))) as { error?: unknown };
  return messageFor(body.error);
};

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
    try {
      const response = await fetch('/api/owner/documents');
      if (!response.ok) {
        setMessage(await errorFrom(response));
        return;
      }
      setDocuments(((await response.json()) as { documents: OwnerDocument[] }).documents);
    } catch {
      setMessage(messageFor('unavailable'));
    }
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
    setMessage('');
    try {
      const response = await fetch('/api/owner/documents', {
        method: 'POST',
        headers: {
          'content-type': 'application/pdf',
          'x-file-name': encodeURIComponent(file.name),
        },
        body: file,
      });
      if (response.ok) form.reset();
      else setMessage(await errorFrom(response));
      await load();
    } catch {
      setMessage(messageFor('unavailable'));
    } finally {
      setUploading(false);
    }
  }

  // If the second factor is older than 10 minutes, Clerk asks for it and sends this again.
  const sendDelete = useReverification(async (id: string) => {
    const response = await fetch(`/api/owner/documents/${id}`, { method: 'DELETE' });
    return response.status === 204 ? {} : ((await response.json()) as { error?: string });
  });

  async function remove({ id, title }: OwnerDocument) {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    setMessage('');
    try {
      const result = await sendDelete(id);
      if (result.error) setMessage(messageFor(result.error));
    } catch {
      setMessage('The document was not deleted.');
    }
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
