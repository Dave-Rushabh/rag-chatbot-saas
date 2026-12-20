export interface Rule {
  method: string;
  path: RegExp;
  headers?: string[];
  timeoutMs?: number;
  /** Clerk asks for the second factor again if it is older than 10 minutes. */
  verifyAgain?: boolean;
}

const ID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const json = ['content-type'];

/**
 * Everything that the dashboard may ask the API. A path outside this list is refused, so the
 * browser can never choose another address inside our network.
 */
const RULES: Rule[] = [
  { method: 'GET', path: /^\/documents$/ },
  {
    method: 'POST',
    path: /^\/documents$/,
    headers: ['content-type', 'content-length', 'x-file-name'],
    timeoutMs: 60_000,
  },
  { method: 'DELETE', path: new RegExp(`^/documents/${ID}$`), verifyAgain: true },
  // A small model without a graphics card can need more than a minute.
  { method: 'POST', path: /^\/questions$/, headers: json, timeoutMs: 180_000 },

  { method: 'GET', path: /^\/credits$/ },
  { method: 'POST', path: /^\/payments$/, headers: json, timeoutMs: 20_000, verifyAgain: true },
  { method: 'POST', path: new RegExp(`^/payments/${ID}/pay-fake$`), verifyAgain: true },

  { method: 'GET', path: /^\/inbox$/ },
  {
    method: 'POST',
    path: new RegExp(`^/inbox/replies/${ID}/answer$`),
    headers: json,
    timeoutMs: 60_000,
  },
  { method: 'DELETE', path: new RegExp(`^/inbox/(?:replies|messages|answers|blocked)/${ID}$`) },

  { method: 'GET', path: /^\/widget$/ },
  { method: 'PUT', path: /^\/widget\/bot$/, headers: json },
  { method: 'PUT', path: /^\/widget\/logo$/, headers: ['content-type', 'content-length'] },
  { method: 'DELETE', path: /^\/widget\/logo$/ },
  { method: 'POST', path: /^\/widget\/sites$/, headers: json, verifyAgain: true },
  { method: 'POST', path: new RegExp(`^/widget/sites/${ID}/verify$`), timeoutMs: 20_000 },
  { method: 'DELETE', path: new RegExp(`^/widget/sites/${ID}$`), verifyAgain: true },
  { method: 'POST', path: /^\/widget\/keys$/, verifyAgain: true },
  { method: 'DELETE', path: new RegExp(`^/widget/keys/${ID}$`), verifyAgain: true },
];

export const findRule = (method: string, path: string) =>
  RULES.find((rule) => rule.method === method && rule.path.test(path));
