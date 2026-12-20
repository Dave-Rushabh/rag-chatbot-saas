import { LIMITS } from '@rag/shared';
import express, { type Request, type Router } from 'express';
import { isIP } from 'node:net';
import { z } from 'zod';
import { answerInChat, type AnswerServices } from './answer.js';
import { requireApproval, requireRecentSecondFactor, sessionOf } from './auth.js';
import { ApiError } from './errors.js';
import { chargeForReply } from './credits.js';
import { leaveMessage, rateReply } from './inbox.js';
import { questionBody } from './questions.js';
import { idOf } from './request.js';
import type { RateLimiter } from './rate-limit.js';
import {
  countMessage,
  countQuestion,
  findBot,
  readVisitor,
  reportBlockedSite,
  startSession,
  type VisitorServices,
} from './visitor.js';
import {
  addKey,
  addSite,
  botSettings,
  readWidget,
  removeSite,
  revokeKey,
  saveBot,
  setLogo,
  verifySite,
  type SiteServices,
} from './widget-settings.js';

const json = express.json({ limit: '8kb' });

/** For the owner. These routes are added to /v1, so they already need sign-in. */
export function addOwnerWidgetRoutes(v1: Router, options: SiteServices & { limit: RateLimiter }) {
  const { pool, limit } = options;

  v1.get('/widget', async (_req, res) => {
    res.json(await readWidget(pool, sessionOf(res).clerkUserId));
  });

  v1.put('/widget/bot', json, async (req, res) => {
    const body = botSettings.safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_settings');
    await saveBot(pool, sessionOf(res).clerkUserId, body.data);
    res.status(204).end();
  });

  v1.put(
    '/widget/logo',
    express.raw({
      type: ['image/png', 'image/jpeg', 'image/webp'],
      limit: LIMITS.logoBytes,
      inflate: false,
    }),
    async (req, res) => {
      const data: unknown = req.body;
      if (!Buffer.isBuffer(data)) throw new ApiError(415, 'not_an_image');
      await setLogo(options, sessionOf(res).clerkUserId, data);
      res.status(204).end();
    },
  );

  v1.delete('/widget/logo', async (_req, res) => {
    await setLogo(options, sessionOf(res).clerkUserId, null);
    res.status(204).end();
  });

  // Websites and keys decide where the bot runs, so they need a recent second factor.
  v1.post('/widget/sites', requireApproval, requireRecentSecondFactor, json, async (req, res) => {
    const body = z.strictObject({ origin: z.string().max(300) }).safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_site');
    await addSite(options, sessionOf(res).clerkUserId, body.data.origin);
    res.status(204).end();
  });

  v1.post('/widget/sites/:id/verify', requireApproval, async (req, res) => {
    const { clerkUserId } = sessionOf(res);
    if (!(await limit(`verify:${clerkUserId}`, 20, 3600))) throw new ApiError(429, 'slow_down');
    res.json({ verified: await verifySite(options, clerkUserId, idOf(req)) });
  });

  v1.delete('/widget/sites/:id', requireRecentSecondFactor, async (req, res) => {
    await removeSite(pool, sessionOf(res).clerkUserId, idOf(req));
    res.status(204).end();
  });

  v1.post('/widget/keys', requireApproval, requireRecentSecondFactor, async (_req, res) => {
    await addKey(pool, sessionOf(res).clerkUserId);
    res.status(204).end();
  });

  v1.delete('/widget/keys/:id', requireRecentSecondFactor, async (req, res) => {
    await revokeKey(pool, sessionOf(res).clerkUserId, idOf(req));
    res.status(204).end();
  });
}

/**
 * The widget server is the only caller of these routes, on the internal network. It passes on
 * the visitor's address. Without a valid one, all such visitors share one limit.
 */
const addressOf = (req: Request) => {
  const address = req.get('x-visitor-address') ?? '';
  return isIP(address) ? address : 'unknown';
};

const keyOf = (req: Request) => {
  const key = req.query['key'];
  return typeof key === 'string' ? key : '';
};

/** For visitors of a customer's website. */
export function createVisitorRouter(options: VisitorServices & AnswerServices): Router {
  const router = express.Router();
  const { pool } = options;

  // Which websites may show the chat for this key. The browser enforces the answer.
  router.get('/visitor/sites', async (req, res) => {
    const bot = await findBot(pool, keyOf(req));
    res.set('Cache-Control', 'no-store').json({ sites: bot?.sites ?? [] });
  });

  // The widget server sends this after it refused to show the chat on another website.
  router.post('/visitor/blocked', json, async (req, res) => {
    const body = z
      .strictObject({ key: z.string().max(100), site: z.string().max(300) })
      .safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_request');
    const { key, site } = body.data;
    await reportBlockedSite(options, { publicKey: key, site, address: addressOf(req) });
    res.status(204).end();
  });

  router.get('/visitor/logo', async (req, res) => {
    const bot = await findBot(pool, keyOf(req));
    if (!bot?.logoKey || !bot.logoType) throw new ApiError(404, 'not_found');
    const data = await options.files.get(bot.logoKey);
    res.set('Cache-Control', 'private, max-age=300').type(bot.logoType).send(Buffer.from(data));
  });

  router.post('/visitor/sessions', json, async (req, res) => {
    const body = z
      .strictObject({ key: z.string().max(100), site: z.string().max(300) })
      .safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_request');
    const { key, site } = body.data;
    res
      .set('Cache-Control', 'no-store')
      .json(await startSession(options, { publicKey: key, site, address: addressOf(req) }));
  });

  router.post('/visitor/questions', express.json({ limit: '32kb' }), async (req, res) => {
    const visitor = await readVisitor(options, req.get('authorization'), addressOf(req));
    const body = questionBody.safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_question');
    await countQuestion(options, visitor, addressOf(req));
    const { ownerId, botId, sessionId, bot } = visitor;
    // The owner may have switched this language off while the chat was open.
    const language = bot.languages.includes(body.data.language) ? body.data.language : 'en';
    const input = { ...body.data, language };
    const reply = await chargeForReply(pool, { ownerId, botId, sessionId, ...input }, () =>
      answerInChat(options, { ownerId, botId, tone: bot.tone, ...input }),
    );
    // The text of the passage stays private. A visitor sees the document's name and the page.
    res.set('Cache-Control', 'no-store').json({
      id: reply.replyId,
      answer: reply.answer,
      // The chat sends this back as the earlier turns, so that a follow-up works.
      english: reply.english,
      sources: reply.sources.map(({ title, page }) => ({ title, page })),
    });
  });

  router.post('/visitor/replies/:id/rating', json, async (req, res) => {
    const visitor = await readVisitor(options, req.get('authorization'), addressOf(req));
    const body = z.strictObject({ helpful: z.boolean() }).safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_request');
    await rateReply(pool, visitor, idOf(req), body.data.helpful);
    res.json({});
  });

  // Shown when the bot has no credits.
  router.post('/visitor/messages', json, async (req, res) => {
    const visitor = await readVisitor(options, req.get('authorization'), addressOf(req));
    const body = z
      .strictObject({ email: z.email().max(254), message: z.string().trim().min(1).max(2000) })
      .safeParse(req.body);
    if (!body.success) throw new ApiError(400, 'bad_message');
    await countMessage(options, visitor, addressOf(req));
    await leaveMessage(pool, visitor, body.data);
    res.json({});
  });

  return router;
}
