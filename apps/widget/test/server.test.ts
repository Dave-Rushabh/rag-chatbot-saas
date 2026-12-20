import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createWidgetServer } from '../dist/server/app.js';
import current from '../releases/current.json';

const listen = async (server: Server) => {
  if (!server.listening)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

let api: Server;
let widget: Server;
let disabled: Server;
let url: string;
let disabledUrl: string;
let sites: string[] = ['https://shop.example.com'];
let received: { url: string; headers: NodeJS.Dict<string | string[]>; body: string }[] = [];

beforeAll(async () => {
  api = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      received.push({ url: req.url ?? '', headers: req.headers, body });
      if (req.url?.startsWith('/visitor/logo')) {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<svg onload="alert(1)">');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ sites }));
    });
  });
  const apiUrl = await listen(api);
  const options = { apiUrl, trustedProxies: 0, disabledVersions: [] as string[] };
  widget = createServer(createWidgetServer(options));
  disabled = createServer(createWidgetServer({ ...options, disabledVersions: [current.version] }));
  url = await listen(widget);
  disabledUrl = await listen(disabled);
});
afterAll(() => {
  for (const server of [api, widget, disabled]) server.close();
});

const KEY = `pub_${'a'.repeat(32)}`;
const SHOP = { referer: 'https://shop.example.com/', 'sec-fetch-dest': 'iframe' };
const frame = (
  base: string,
  query = `bot=${KEY}&v=${current.version}`,
  headers: Record<string, string> = SHOP,
) => fetch(`${base}/frame?${query}`, { headers });

test('a released loader can be loaded by any website and never changes', async () => {
  const reply = await fetch(`${url}/widget/${current.version}/loader.js`);
  expect(reply.status).toBe(200);
  expect(reply.headers.get('access-control-allow-origin')).toBe('*');
  expect(reply.headers.get('cache-control')).toContain('immutable');
  for (const version of ['9.9.9', '..%2f..%2fpackage.json', 'current.json']) {
    expect((await fetch(`${url}/widget/${version}/loader.js`)).status).toBe(404);
  }
});

test('the browser is told to show the chat only on verified websites', async () => {
  const policy = (await frame(url)).headers.get('content-security-policy');
  expect(policy).toContain('frame-ancestors https://shop.example.com');
  expect(policy).toContain("script-src 'self'");
  expect(policy).not.toContain('unsafe');

  sites = ['https://shop.example.com', "https://x.example; script-src 'unsafe-inline'", '*'];
  const checked = (await frame(url)).headers.get('content-security-policy') ?? '';
  expect(checked.endsWith('frame-ancestors https://shop.example.com')).toBe(true);
  sites = [];
  const refused = await frame(url);
  expect(refused.status).toBe(403);
  expect(refused.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  sites = ['https://shop.example.com'];
  // The API leaves out the owner's own website, so this report does nothing there.
  await vi.waitFor(() => {
    expect(received.at(-1)?.url).toBe('/visitor/blocked');
  });
});

test('the chat page is not even sent to another website', async () => {
  received = [];
  for (const referer of [
    'https://competitor.example/',
    'https://shop.example.com.competitor.example/',
    'https://competitor.example/?https://shop.example.com',
    'http://shop.example.com/',
    'null',
    '',
  ]) {
    const reply = await frame(url, undefined, { ...SHOP, referer });
    expect([referer, reply.status]).toEqual([referer, 403]);
    expect(await reply.text()).not.toContain('<');
  }
  // The owner hears about real websites only, and only once for each try.
  const reports = () => received.filter((item) => item.url === '/visitor/blocked');
  await vi.waitFor(() => {
    expect(reports().map(({ body }) => JSON.parse(body) as unknown)).toHaveLength(4);
  });
  expect(reports().map(({ body }) => JSON.parse(body) as unknown)).toContainEqual({
    key: KEY,
    site: 'https://competitor.example',
  });
  const { referer } = SHOP;
  expect((await frame(url, undefined, { referer })).status).toBe(403);
  const opened = { referer, 'sec-fetch-dest': 'document' };
  expect((await frame(url, undefined, opened)).status).toBe(403);
  expect((await frame(url)).status).toBe(200);
});

test('a disabled version stops, also for browsers that still have the loader', async () => {
  expect((await fetch(`${disabledUrl}/widget/${current.version}/loader.js`)).status).toBe(404);
  expect((await frame(disabledUrl)).status).toBe(403);
  expect((await frame(url, `bot=${KEY}`)).status).toBe(403);
  expect((await frame(url)).status).toBe(200);
});

test('only the chat page itself can use the API, with the real address of the visitor', async () => {
  const send = (headers: Record<string, string>) =>
    fetch(`${url}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: '{}',
    });
  received = [];
  for (const site of ['cross-site', 'same-site', 'none']) {
    expect((await send({ 'sec-fetch-site': site })).status).toBe(403);
  }
  expect(received).toEqual([]);

  const forged = { 'x-forwarded-for': '8.8.8.8', 'x-visitor-address': '8.8.8.8' };
  await send({ 'sec-fetch-site': 'same-origin', cookie: '__session=owner', ...forged });
  expect(received[0]?.url).toBe('/visitor/sessions');
  expect(received[0]?.headers['x-visitor-address']).toBe('127.0.0.1');
  expect(received[0]?.headers.cookie).toBeUndefined();
});

test('a logo that is not a normal image is not passed on', async () => {
  expect((await fetch(`${url}/logo?bot=${KEY}`)).status).toBe(404);
});
