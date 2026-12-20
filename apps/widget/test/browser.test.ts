import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildRelease, scriptTag } from '../scripts/release.mjs';

/**
 * Uses a real Chrome with two local websites: the customer's page and our own origin.
 * The frame below is a test page. The real chat frame arrives in stage 3.
 */
const FRAME = `<!doctype html><script>
  parent.postMessage({ v: 1, type: 'resize', height: 300 }, '*');
  parent.postMessage({ v: 1, type: 'ready' }, '*');
  let canRead = true;
  try { parent.document.title } catch { canRead = false }
  document.title = canRead ? 'can read customer page' : 'separated';
</script>`;

let outDir: string;
let browser: Browser;
let ours: Server;
let customer: Server;
let ourOrigin: string;
let customerOrigin: string;
let tag: string;
let changeFile = false;

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'widget-browser-'));
  let loaderPath = '';
  ours = createServer((req, res) => {
    void (async () => {
      if (req.url?.startsWith('/widget/')) {
        const file = await readFile(loaderPath, 'utf8');
        res.writeHead(200, {
          'content-type': 'text/javascript',
          'access-control-allow-origin': '*',
        });
        res.end(changeFile ? `${file}\nwindow.stolen = document.cookie;` : file);
      } else {
        res.writeHead(200, { 'content-type': 'text/html' }).end(FRAME);
      }
    })();
  });
  ourOrigin = `http://localhost:${await listen(ours)}`;
  const version = '0.0.1-dev';
  const release = await buildRelease({ version, frameOrigin: ourOrigin, outDir });
  loaderPath = release.path;
  tag = scriptTag({
    scriptOrigin: ourOrigin,
    version,
    integrity: release.integrity,
    botKey: `pub_${'a'.repeat(16)}`,
  });

  customer = createServer((_req, res) => {
    res.writeHead(200, {
      'content-type': 'text/html',
      // The strict policy that a customer needs to allow: our origin, twice.
      'content-security-policy': `default-src 'none'; script-src ${ourOrigin}; frame-src ${ourOrigin}`,
    });
    res.end(`<!doctype html><title>Customer shop</title><body>${tag}</body>`);
  });
  customerOrigin = `http://127.0.0.1:${await listen(customer)}`;
  browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
});
afterAll(async () => {
  await browser.close();
  ours.close();
  customer.close();
  await rm(outDir, { recursive: true });
});
beforeEach(() => {
  changeFile = false;
});

test('the widget loads on a page with a strict policy and stays separate', async () => {
  const page = await browser.newPage();
  await page.goto(customerOrigin);
  const iframe = page.locator('iframe[title="Chat"]');
  await iframe.waitFor({ state: 'visible' });
  expect(await iframe.evaluate((element) => element.style.height)).toBe('300px');
  const frame = page.frames().find((item) => item.url().startsWith(ourOrigin));
  expect(await frame?.title()).toBe('separated');
  await page.close();
});

test('messages from the customer page itself are ignored', async () => {
  const page = await browser.newPage();
  await page.goto(customerOrigin);
  const iframe = page.locator('iframe[title="Chat"]');
  await iframe.waitFor({ state: 'visible' });
  await page.evaluate(() => {
    window.postMessage({ v: 1, type: 'resize', height: 700 }, '*');
  });
  await page.waitForTimeout(200);
  expect(await iframe.evaluate((element) => element.style.height)).toBe('300px');
  await page.close();
});

test('the browser blocks a widget file that was changed', async () => {
  changeFile = true;
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('console', (message) => errors.push(message.text()));
  await page.goto(customerOrigin);
  await page.waitForTimeout(300);
  expect(await page.locator('iframe').count()).toBe(0);
  expect(await page.evaluate(() => 'stolen' in window)).toBe(false);
  expect(errors.join('\n')).toMatch(/integrity/i);
  await page.close();
});
