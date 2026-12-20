import express from 'express';
import { readFileSync } from 'node:fs';

/**
 * A small invented shop that uses the widget like a real customer would. It runs on its own
 * origin. Open it with ?key=pub_... to choose a bot.
 */
const widgetOrigin = process.env['WIDGET_ORIGIN'] ?? '';
if (!URL.canParse(widgetOrigin) || new URL(widgetOrigin).origin !== widgetOrigin) {
  console.error('Refusing to start. WIDGET_ORIGIN must be an exact origin.');
  process.exit(1);
}
const current = JSON.parse(
  readFileSync(new URL('../../releases/current.json', import.meta.url), 'utf8'),
) as { version: string; integrity: string };

const app = express();
app.disable('x-powered-by');
app.get('/health/live', (_req, res) => {
  res.json({ status: 'ok' });
});
app.get('/', (req, res) => {
  const { key } = req.query;
  const valid = typeof key === 'string' && /^pub_[A-Za-z0-9]{32}$/.test(key);
  const tag = valid
    ? `<script src="${widgetOrigin}/widget/${current.version}/loader.js" integrity="${current.integrity}" crossorigin="anonymous" data-bot="${key}" defer></script>`
    : '<p><strong>No chat yet.</strong> Open this page from your dashboard.</p>';
  // The lines that the dashboard tells customers to add to their own policy.
  res.set(
    'Content-Security-Policy',
    `default-src 'none'; style-src 'unsafe-inline'; script-src ${widgetOrigin}; frame-src ${widgetOrigin}`,
  );
  res.type('html').send(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Blue Lantern Bicycles (demo)</title>
<style>body{max-width:40rem;margin:3rem auto;padding:0 1rem;font:1.1rem/1.6 Georgia,serif}</style>
<h1>Blue Lantern Bicycles</h1>
<p>An invented shop, to show the chatbot on a customer's website.</p>
<p>We sell and repair bicycles in Ahmedabad. Ask the chat about opening hours, delivery or repairs.</p>
${tag}
</html>`);
});
app.listen(Number(process.env['PORT'] || 3003), () => {
  console.log('demo site started');
});
