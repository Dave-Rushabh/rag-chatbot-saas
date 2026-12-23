import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

// Creates .env with random local passwords. An existing .env is never changed.
const { CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain } = process.env;

if (existsSync('.env')) {
  console.log('.env already exists, so it was not changed.');
} else {
  const originOf = (port) =>
    CODESPACE_NAME && domain
      ? `https://${CODESPACE_NAME}-${port}.${domain}`
      : `http://localhost:${port}`;
  const text = readFileSync('.env.example', 'utf8')
    .replace(/^#.*\n/gm, '')
    .replace(/change-me/g, () => randomBytes(24).toString('hex'))
    .replace(/^(\w+_ORIGIN)=.*:(\d+)$/gm, (_, name, port) => `${name}=${originOf(port)}`)
    // In a codespace, GitHub's port forwarding is one proxy in front of the widget server.
    .replace(/^TRUSTED_PROXIES=0$/m, `TRUSTED_PROXIES=${CODESPACE_NAME ? 1 : 0}`)
    .trimStart();
  writeFileSync('.env', text, { mode: 0o600 });
  console.log(`Created .env for ${originOf(3000)}`);
}

// In a codespace, the data goes to the disk that stays. See scripts/codespace-disk.sh.
if (CODESPACE_NAME && !/^COMPOSE_FILE=/m.test(readFileSync('.env', 'utf8'))) {
  appendFileSync('.env', '\nCOMPOSE_FILE=compose.yaml:compose.codespaces.yaml\n');
  console.log('Added COMPOSE_FILE to .env, for the larger disk of a codespace.');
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
