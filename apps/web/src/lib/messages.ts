/** Sentences for the short codes that the API returns. */
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Your session ended. Reload the page and sign in again.',
  second_factor_required: 'Sign out, then sign in again with your authenticator code.',
  not_approved: 'Your email address is not on the approved list for this demo.',
  verify_again: 'Please confirm that it is you, then try again.',
  not_a_pdf: 'This file is not a PDF.',
  too_large: 'This file is too large.',
  too_many_documents: 'You have 20 documents, which is the limit. Delete one first.',
  slow_down: 'That is too many requests. Wait a little, then try again.',
  bad_question: 'Write a question of 3 to 500 characters.',
  bad_plan: 'This plan does not exist.',
  bad_answer: 'Write an answer of up to 1,000 characters.',
  too_many_answers: 'You have 200 answers of your own, which is the limit. Delete one first.',
  bad_site: 'Write the exact address, such as https://www.example.com, without a path.',
  too_many_sites: 'You have 10 websites, which is the limit. Remove one first.',
  too_many_keys: 'You have 5 active keys, which is the limit. Cancel one first.',
  bad_settings: 'Some settings are not valid. Check them and try again.',
  not_an_image: 'This file is not a PNG, JPEG or WebP image.',
  unreadable: 'The PDF is damaged and could not be read.',
  encrypted: 'The PDF is protected with a password. Remove it and upload the file again.',
  too_many_pages: 'The PDF has more than 200 pages.',
  too_much_text: 'The PDF contains too much text.',
  no_text: 'No text was found. It may be a scan, and scans are not supported yet.',
  too_slow: 'Reading the PDF took too long.',
  internal: 'Processing failed. Delete the document and upload it again.',
};

export const messageFor = (code: unknown) =>
  (typeof code === 'string' && Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : undefined) ??
  'Something went wrong. Try again in a minute.';
