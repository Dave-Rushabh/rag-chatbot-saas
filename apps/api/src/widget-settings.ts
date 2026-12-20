import {
  audit,
  LANGUAGE_CODES,
  LIMITS,
  withOwner,
  withOwnerId,
  type DbClient,
  type FileStore,
  type Pool,
  type Tone,
} from '@rag/shared';
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getBotId } from './documents.js';
import { ApiError } from './errors.js';
import { FILE_PATH, isSiteControlled, recordName } from './site-check.js';

export interface SiteServices {
  pool: Pool;
  files: FileStore;
  /** Websites for development that need no proof, such as http://localhost:3003. */
  devSites: string[];
  /** Replaced in tests. */
  checkSite?: typeof isSiteControlled;
}

export const botSettings = z.strictObject({
  name: z.string().trim().min(1).max(80),
  color: z
    .string()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/),
  greeting: z.string().trim().min(1).max(200),
  tone: z.enum(['friendly', 'formal', 'brief'] satisfies Tone[]),
  dailyReplies: z.int().min(0).max(10_000),
  /** English is always on, so it is left out. The order is ours. */
  languages: z
    .array(z.enum(LANGUAGE_CODES))
    .max(LANGUAGE_CODES.length)
    .transform((chosen) => LANGUAGE_CODES.filter((code) => code !== 'en' && chosen.includes(code)))
    .default([]),
});

/** One exact origin: https, no path, no wildcard. http only for a listed development site. */
export function normalizeOrigin(input: string, devSites: string[]): string {
  const text = input.trim().toLowerCase().replace(/\/$/, '');
  if (devSites.includes(text)) return text;
  if (!URL.canParse(text)) throw new ApiError(400, 'bad_site');
  const url = new URL(text);
  const exact = url.origin === text && url.protocol === 'https:' && !url.port;
  const name = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
  if (!exact || text.length > 260 || !name.test(url.hostname)) throw new ApiError(400, 'bad_site');
  return text;
}

export async function readWidget(pool: Pool, clerkUserId: string) {
  return withOwner(pool, clerkUserId, async (client, owner) => {
    const botId = await getBotId(client, owner.id);
    const bot = await client.query(
      `SELECT name, color, greeting, tone, languages, daily_replies AS "dailyReplies",
              logo_key IS NOT NULL AS "hasLogo"
       FROM bots WHERE id = $1`,
      [botId],
    );
    const sites = await client.query<{ id: string; origin: string; status: string; token: string }>(
      `SELECT id, origin, status, verification_token AS token
       FROM allowed_sites WHERE bot_id = $1 AND status <> 'revoked' ORDER BY created_at, id`,
      [botId],
    );
    const keys = await client.query(
      `SELECT id, public_key AS "publicKey", created_at AS "createdAt"
       FROM widget_keys WHERE bot_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC, id`,
      [botId],
    );
    return {
      bot: bot.rows[0] as unknown,
      keys: keys.rows as unknown[],
      sites: sites.rows.map((site) => ({
        id: site.id,
        origin: site.origin,
        verified: site.status === 'verified',
        proof: {
          file: site.origin + FILE_PATH,
          record: recordName(new URL(site.origin).hostname),
          value: site.token,
        },
      })),
    };
  });
}

export async function saveBot(
  pool: Pool,
  clerkUserId: string,
  bot: z.infer<typeof botSettings>,
): Promise<void> {
  await withOwner(pool, clerkUserId, async (client, owner) => {
    const botId = await getBotId(client, owner.id);
    await client.query(
      `UPDATE bots SET name = $2, color = $3, greeting = $4, tone = $5, daily_replies = $6,
              languages = $7
       WHERE id = $1`,
      [botId, bot.name, bot.color, bot.greeting, bot.tone, bot.dailyReplies, bot.languages],
    );
    await audit(client, owner.id, 'bot.changed');
  });
}

export async function addSite(
  { pool, devSites }: SiteServices,
  clerkUserId: string,
  input: string,
): Promise<void> {
  const origin = normalizeOrigin(input, devSites);
  await withOwner(pool, clerkUserId, async (client, owner) => {
    const botId = await getBotId(client, owner.id); // also locks, so the count is safe
    await requireRoom(client, 'allowed_sites', LIMITS.sitesPerOwner, 'too_many_sites');
    await client.query(
      `INSERT INTO allowed_sites (owner_id, bot_id, origin) VALUES ($1, $2, $3)
       ON CONFLICT (bot_id, origin) DO NOTHING`,
      [owner.id, botId, origin],
    );
    await audit(client, owner.id, 'site.added', { origin });
  });
}

/** Looks for the proof and stores the result. Returns whether the website is verified. */
export async function verifySite(
  { pool, devSites, checkSite = isSiteControlled }: SiteServices,
  clerkUserId: string,
  siteId: string,
): Promise<boolean> {
  const site = await withOwner(pool, clerkUserId, async (client, owner) => {
    const { rows } = await client.query<{ origin: string; token: string }>(
      'SELECT origin, verification_token AS token FROM allowed_sites WHERE id = $1',
      [siteId],
    );
    if (!rows[0]) throw new ApiError(404, 'not_found');
    return { ...rows[0], ownerId: owner.id };
  });

  // Outside the transaction, because a slow website must not hold a database connection.
  const verified = devSites.includes(site.origin) || (await checkSite(site.origin, site.token));
  if (!verified) return false;
  await withOwnerId(pool, site.ownerId, async (client) => {
    await client.query(
      "UPDATE allowed_sites SET status = 'verified', verified_at = now() WHERE id = $1",
      [siteId],
    );
    await audit(client, site.ownerId, 'site.verified', { origin: site.origin });
  });
  return true;
}

export async function removeSite(pool: Pool, clerkUserId: string, siteId: string): Promise<void> {
  await withOwner(pool, clerkUserId, async (client, owner) => {
    const { rows } = await client.query<{ origin: string }>(
      'DELETE FROM allowed_sites WHERE id = $1 RETURNING origin',
      [siteId],
    );
    if (!rows[0]) throw new ApiError(404, 'not_found');
    await audit(client, owner.id, 'site.removed', { origin: rows[0].origin });
  });
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function newPublicKey(): string {
  let key = '';
  while (key.length < 32) {
    // Bytes above 247 are skipped, so that every character is equally likely.
    for (const byte of randomBytes(48)) {
      if (byte < 248 && key.length < 32) key += ALPHABET.charAt(byte % 62);
    }
  }
  return `pub_${key}`;
}

/** The old key keeps working until the owner cancels it, so a website can change over calmly. */
export async function addKey(pool: Pool, clerkUserId: string): Promise<void> {
  await withOwner(pool, clerkUserId, async (client, owner) => {
    const botId = await getBotId(client, owner.id);
    await requireRoom(
      client,
      'widget_keys WHERE revoked_at IS NULL',
      LIMITS.activeKeysPerOwner,
      'too_many_keys',
    );
    const { rows } = await client.query<{ id: string }>(
      'INSERT INTO widget_keys (owner_id, bot_id, public_key) VALUES ($1, $2, $3) RETURNING id',
      [owner.id, botId, newPublicKey()],
    );
    await audit(client, owner.id, 'widget_key.added', { keyId: rows[0]?.id ?? '' });
  });
}

export async function revokeKey(pool: Pool, clerkUserId: string, keyId: string): Promise<void> {
  await withOwner(pool, clerkUserId, async (client, owner) => {
    const { rowCount } = await client.query(
      'UPDATE widget_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [keyId],
    );
    if (rowCount === 0) throw new ApiError(404, 'not_found');
    await audit(client, owner.id, 'widget_key.revoked', { keyId });
  });
}

type CountedTable = 'allowed_sites' | 'widget_keys WHERE revoked_at IS NULL';
async function requireRoom(client: DbClient, table: CountedTable, max: number, code: string) {
  const { rows } = await client.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM ${table}`,
  );
  if ((rows[0]?.count ?? 0) >= max) throw new ApiError(409, code);
}

/** Looks at the first bytes. SVG is refused, because it can contain scripts. */
export function imageType(data: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const start = Buffer.from(data.subarray(0, 12)).toString('latin1');
  if (start.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (start.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (start.startsWith('RIFF') && start.endsWith('WEBP')) return 'image/webp';
  return null;
}

/** Saves a new logo, or removes it when `data` is null. */
export async function setLogo(
  { pool, files }: SiteServices,
  clerkUserId: string,
  data: Uint8Array | null,
): Promise<void> {
  const type = data && imageType(data);
  if (data && !type) throw new ApiError(415, 'not_an_image');
  const key = data ? randomUUID() : null;
  if (data && key) await files.put(key, data);
  let old: string | null;
  try {
    old = await withOwner(pool, clerkUserId, async (client, owner) => {
      const botId = await getBotId(client, owner.id);
      const { rows } = await client.query<{ key: string | null }>(
        'SELECT logo_key AS key FROM bots WHERE id = $1',
        [botId],
      );
      await client.query('UPDATE bots SET logo_key = $2, logo_type = $3 WHERE id = $1', [
        botId,
        key,
        type,
      ]);
      await audit(client, owner.id, 'bot.logo_changed');
      return rows[0]?.key ?? null;
    });
  } catch (error) {
    if (key) await files.remove(key);
    throw error;
  }
  if (old) await files.remove(old);
}
