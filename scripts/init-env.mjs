import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

// Creates .env with random local passwords. An existing .env is never changed.
const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain } = process.env;

if (existsSync('.env')) {
  console.log('.env already exists, so it was not changed.');
} else {
  const origin =
    CODESPACE_NAME && domain ? `https://${CODESPACE_NAME}-3000.${domain}` : 'http://localhost:3000';
  const text = readFileSync('.env.example', 'utf8')
    .replace(/^#.*\n/gm, '')
    .replace(/change-me/g, () => randomBytes(24).toString('hex'))
    .replace(/^APP_ORIGIN=.*$/m, `APP_ORIGIN=${origin}`)
    .trimStart();
  writeFileSync('.env', text, { mode: 0o600 });
  console.log(`Created .env for ${origin}`);
}

const needed = {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'The website and API will refuse to start without it.',
  CLERK_SECRET_KEY: 'The website and API will refuse to start without it.',
  APPROVED_EMAILS: 'Nobody can upload documents or ask questions without it.',
};
const file = readFileSync('.env', 'utf8');
for (const [name, reason] of Object.entries(needed)) {
  const inFile = new RegExp(`^${name}=.+$`, 'm').test(file);
  if (!process.env[name] && !inFile) {
    console.warn(`${name} is not set. ${reason}`);
  }
}
