import { parentPort, workerData } from 'node:worker_threads';
import { getDocumentProxy } from 'unpdf';

/**
 * Reads the text of one PDF. It runs in its own thread, so a slow or huge file can be
 * stopped from outside (see extract.ts). Uploaded PDFs are untrusted.
 */
interface Input {
  bytes: Uint8Array;
  maxPages: number;
  maxCharacters: number;
}

async function read({ bytes, maxPages, maxCharacters }: Input) {
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  if (pdf.numPages > maxPages) return { failure: 'too_many_pages' };

  const pages: string[] = [];
  let characters = 0;
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    let text = '';
    for (const item of items) {
      if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      if (characters + text.length > maxCharacters) return { failure: 'too_much_text' };
    }
    characters += text.length;
    pages.push(text);
    page.cleanup();
  }
  return { pages };
}

try {
  parentPort?.postMessage(await read(workerData as Input));
} catch (error) {
  const encrypted = error instanceof Error && error.name === 'PasswordException';
  parentPort?.postMessage({ failure: encrypted ? 'encrypted' : 'unreadable' });
}
