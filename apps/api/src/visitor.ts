import {
  LIMITS,
  withOwnerId,
  type FileStore,
  type Language,
  type Pool,
  type Tone,
} from '@rag/shared';
import { jwtVerify, SignJWT } from 'jose';
import { createHmac, randomUUID } from 'node:crypto';
import { ApiError } from './errors.js';
import { isIPv6 } from 'node:net';
import type { RateLimiter } from './rate-limit.js';

/**
 * Visitors of a customer's website. They have no account, so nothing here uses Clerk.
 *
 * A visitor gets a token for one bot, one website, one network and 15 minutes. The browser tells us which
 * website shows the chat. Outside a browser this can be faked, so a copied public key still
 * works in a script. That is why the limits below exist.
 */
export interface VisitorServices {
  pool: Pool;
  files: FileStore;
  limit: RateLimiter;
  /** Signs the tokens. Nothing else uses this secret. */
  tokenSecret: Uint8Array;
}

export interface Visitor {
  ownerId: string;
  botId: string;
  sessionId: string;
  publicKey: string;
  site: string;
}

export interface VisitorBot {
  ownerId: string;
  botId: string;
  name: string;
  color: string;
  greeting: string;
  tone: Tone;
  dailyReplies: number;
  /** Besides English. */
  languages: Language[];
  logoKey: string | null;
  logoType: string | null;
  sites: string[];
}

const KEY = /^pub_[A-Za-z0-9]{32}$/;

/** The bot behind a public key, with its verified websites. null for an unknown key. */
export async function findBot(pool: Pool, publicKey: string): Promise<VisitorBot | null> {
  if (!KEY.test(publicKey)) return null;
  const found = await pool.query<{ ownerId: string; botId: string }>(
    'SELECT owner_id AS "ownerId", bot_id AS "botId" FROM find_widget($1)',
    [publicKey],
  );
  const ids = found.rows[0];
  if (!ids) return null;
  return withOwnerId(pool, ids.ownerId, async (client) => {
    const bot = await client.query<Omit<VisitorBot, 'ownerId' | 'botId' | 'sites'>>(
      `SELECT name, color, greeting, tone, languages, daily_replies AS "dailyReplies",
              logo_key AS "logoKey", logo_type AS "logoType"
       FROM bots WHERE id = $1`,
      [ids.botId],
    );
    const sites = await client.query<{ origin: string }>(
      "SELECT origin FROM allowed_sites WHERE bot_id = $1 AND status = 'verified'",
      [ids.botId],
    );
    if (!bot.rows[0]) return null;
    return { ...ids, ...bot.rows[0], sites: sites.rows.map((row) => row.origin) };
  });
}

/** Counts per address without storing the address: it is turned into a keyed hash. */
const addressKey = (address: string, secret: Uint8Array) =>
  createHmac('sha256', secret).update(`address:${address}`).digest('base64url').slice(0, 22);

/**
 * The network of an address: the first three numbers of IPv4, or the first half of IPv6. Phones
 * often change the rest of their address, and that must not end a chat.
 */
export function networkOf(address: string): string {
  if (!isIPv6(address)) return address.split('.').slice(0, 3).join('.');
  const [start = '', end] = address.toLowerCase().split('::');
  const groups = start ? start.split(':') : [];
  if (end !== undefined) {
    const last = end ? end.split(':').length : 0;
    while (groups.length + last < 8) groups.push('0');
  }
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}

async function requireRoom(limit: RateLimiter, key: string, max: number, seconds: number) {
  if (!(await limit(key, max, seconds))) throw new ApiError(429, 'slow_down');
}

export async function startSession(
  { pool, limit, tokenSecret }: VisitorServices,
  input: { publicKey: string; site: string; address: string },
) {
  const max = LIMITS.visitor;
  const address = addressKey(input.address, tokenSecret);
  await requireRoom(limit, `visit:${address}`, max.sessionsPerAddressPerHour, 3600);
  const bot = await findBot(pool, input.publicKey);
  // One answer for a wrong key and a wrong website, so that nobody can test keys.
  if (!bot?.sites.includes(input.site)) throw new ApiError(403, 'not_allowed_here');

  const token = await new SignJWT({
    key: input.publicKey,
    site: input.site,
    net: addressKey(networkOf(input.address), tokenSecret),
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setAudience('visitor')
    .setSubject(randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${max.sessionMinutes}m`)
    .sign(tokenSecret);
  return {
    token,
    bot: {
      name: bot.name,
      color: bot.color,
      greeting: bot.greeting,
      languages: bot.languages,
      hasLogo: bot.logoKey !== null,
    },
  };
}

/**
 * Checks a visitor's token. The key and the website are looked up again for every question, so
 * cancelling a key or removing a website works at once and not after 15 minutes. A token that
 * moved to another network is refused, so it cannot be handed to other people.
 */
export async function readVisitor(
  { pool, tokenSecret }: VisitorServices,
  authorization: string | undefined,
  address: string,
): Promise<Visitor & { bot: VisitorBot }> {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization ?? '')?.[1];
  const expired = new ApiError(401, 'session_ended');
  if (!token) throw expired;
  const { payload } = await jwtVerify(token, tokenSecret, {
    algorithms: ['HS256'],
    audience: 'visitor',
    requiredClaims: ['sub', 'exp'],
  }).catch(() => {
    throw expired;
  });
  const { key, site, sub, net } = payload;
  if (typeof key !== 'string' || typeof site !== 'string' || !sub) throw expired;
  if (net !== addressKey(networkOf(address), tokenSecret)) throw expired;
  const bot = await findBot(pool, key);
  if (!bot?.sites.includes(site)) throw new ApiError(403, 'not_allowed_here');
  return { ownerId: bot.ownerId, botId: bot.botId, sessionId: sub, publicKey: key, site, bot };
}

const ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

/**
 * Remembers a website that tried to show a bot without being on its list, so that the owner can
 * see where the script tag was copied to. The browser names the website, so a program can invent
 * one. That is why the number of reports and of websites is limited.
 */
export async function reportBlockedSite(
  { pool, limit, tokenSecret }: VisitorServices,
  input: { publicKey: string; site: string; address: string },
): Promise<void> {
  const { site } = input;
  if (!ORIGIN.test(site) || site.length > 260) return;
  const max = LIMITS.visitor.blockedReportsPerAddressPerHour;
  await requireRoom(limit, `blocked:${addressKey(input.address, tokenSecret)}`, max, 3600);
  const bot = await findBot(pool, input.publicKey);
  if (!bot) return;
  await withOwnerId(pool, bot.ownerId, async (client) => {
    // The owner's own websites are left out, also those that still wait for their proof.
    // The same website without https is not a copy either.
    const own = await client.query(
      'SELECT FROM allowed_sites WHERE bot_id = $1 AND origin = ANY($2)',
      [bot.botId, [site, site.replace('http:', 'https:')]],
    );
    if (own.rowCount) return;
    const again = await client.query(
      `UPDATE blocked_sites SET tries = least(tries, 999999) + 1, last_seen = now()
       WHERE bot_id = $1 AND origin = $2`,
      [bot.botId, site],
    );
    if (again.rowCount) return;
    await client.query(
      `INSERT INTO blocked_sites (owner_id, bot_id, origin)
       SELECT $1, $2, $3 WHERE (SELECT count(*) FROM blocked_sites) < $4
       ON CONFLICT (bot_id, origin) DO NOTHING`,
      [bot.ownerId, bot.botId, site, LIMITS.blockedSitesPerOwner],
    );
  });
}

/** Small limits first, so that one visitor cannot use up the limit of the whole bot. */
export async function countQuestion(
  { limit, tokenSecret }: VisitorServices,
  visitor: Visitor & { bot: VisitorBot },
  rawAddress: string,
): Promise<void> {
  const max = LIMITS.visitor;
  const address = addressKey(rawAddress, tokenSecret);
  await requireRoom(limit, `say:${visitor.sessionId}`, max.questionsPerSessionPerMinute, 60);
  await requireRoom(limit, `say:${address}`, max.questionsPerAddressPerMinute, 60);
  await requireRoom(limit, `say:${address}`, max.questionsPerAddressPerDay, 86_400);
  if (!(await limit(`bot:${visitor.botId}`, visitor.bot.dailyReplies, 86_400))) {
    throw new ApiError(429, 'bot_is_resting');
  }
}

export async function countMessage(
  { limit, tokenSecret }: VisitorServices,
  visitor: Visitor,
  rawAddress: string,
): Promise<void> {
  const address = addressKey(rawAddress, tokenSecret);
  await requireRoom(limit, `message:${address}`, 3, 3600);
  await requireRoom(limit, `message:${visitor.botId}`, 50, 86_400);
}
