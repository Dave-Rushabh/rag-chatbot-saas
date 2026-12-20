import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { isPublicAddress, isSiteControlled, readSmallFile } from '../src/site-check.js';

test('private and special addresses are refused', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.18.0.5',
    '192.168.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    'fe80::1',
    'fd00::1',
    '2002:a00:1::',
    '2001:0:a00:1::',
    'localhost',
    '',
  ]) {
    expect(isPublicAddress(address), address).toBe(false);
  }
  for (const address of ['1.1.1.1', '93.184.215.14', '2606:4700:4700::1111']) {
    expect(isPublicAddress(address), address).toBe(true);
  }
});

const TOKEN = 'a'.repeat(64);
const SITE = 'https://shop.example.com';
const tools = (changes: {
  addresses?: string[];
  records?: string[];
  file?: string;
  onRead?: (address: string) => void;
}) => ({
  addressesOf: () => Promise.resolve(changes.addresses ?? ['1.1.1.1']),
  textRecordsOf: () =>
    changes.records ? Promise.resolve(changes.records) : Promise.reject(new Error('none')),
  readFile: (_host: string, address: string) => {
    changes.onRead?.(address);
    return changes.file === undefined
      ? Promise.reject(new Error('not found'))
      : Promise.resolve(changes.file);
  },
});

test('a file or a DNS record with the exact value is a proof', async () => {
  expect(await isSiteControlled(SITE, TOKEN, tools({ file: `${TOKEN}\n` }))).toBe(true);
  expect(await isSiteControlled(SITE, TOKEN, tools({ records: ['other', TOKEN] }))).toBe(true);
  expect(await isSiteControlled(SITE, TOKEN, tools({}))).toBe(false);
  expect(await isSiteControlled(SITE, TOKEN, tools({ file: `x${TOKEN}` }))).toBe(false);
  expect(await isSiteControlled(SITE, TOKEN, tools({ records: [`${TOKEN} x`] }))).toBe(false);
});

test('nothing is opened when one of the addresses is private', async () => {
  const opened: string[] = [];
  const onRead = (address: string) => opened.push(address);
  for (const addresses of [['10.0.0.1'], ['1.1.1.1', '127.0.0.1'], ['::1', '1.1.1.1'], []]) {
    const result = await isSiteControlled(SITE, TOKEN, tools({ addresses, file: TOKEN, onRead }));
    expect(result).toBe(false);
  }
  expect(opened).toEqual([]);
  await isSiteControlled(SITE, TOKEN, tools({ addresses: ['1.1.1.1', '1.0.0.1'], onRead }));
  expect(opened).toEqual(['1.1.1.1']); // exactly the address that was checked
});

test('only https on the normal port, and only names', async () => {
  const all = tools({ file: TOKEN, records: [TOKEN] });
  for (const site of [
    'http://shop.example.com',
    'https://shop.example.com:8443',
    'https://1.1.1.1',
    'https://localhost',
  ]) {
    expect(await isSiteControlled(site, TOKEN, all), site).toBe(false);
  }
});

let server: Server;
let port: number;
let ca: string;
let answer: (req: IncomingMessage, res: ServerResponse) => void;
let folder: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'cert-'));
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=shop.example.com',
      '-addext',
      'subjectAltName=DNS:shop.example.com',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'ignore' },
  );
  ca = readFileSync(cert, 'utf8');
  server = createServer({ key: readFileSync(key), cert: ca }, (req, res) => {
    answer(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.close();
  rmSync(folder, { recursive: true });
});

test('reading the file: right name, no redirects, no large answers', async () => {
  const read = (host = 'shop.example.com') =>
    readSmallFile(host, '127.0.0.1', '/proof.txt', { port, ca });
  let host: string | undefined;
  let opened = 0;
  answer = (req, res) => {
    host = req.headers.host;
    res.end('hello');
  };
  expect(await read()).toBe('hello');
  expect(host).toBe('shop.example.com');
  await expect(read('other.example.com')).rejects.toThrow(/certificate/i);

  answer = (_req, res) => {
    opened += 1;
    res.writeHead(302, { location: `https://127.0.0.1:${port}/secret` }).end('hello');
  };
  await expect(read()).rejects.toThrow('Not found');
  expect(opened).toBe(1);

  answer = (_req, res) => res.end('x'.repeat(2000));
  await expect(read()).rejects.toThrow('Too large');
});

test('a website that never answers is given up', async () => {
  answer = () => undefined;
  const started = Date.now();
  await expect(readSmallFile('shop.example.com', '127.0.0.1', '/', { port, ca })).rejects.toThrow();
  expect(Date.now() - started).toBeLessThan(6_500);
  server.closeAllConnections();
}, 10_000);
