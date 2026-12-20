import { lookup, resolveTxt } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

/**
 * Checks that an owner controls a website, by looking for a random value that only the owner
 * was shown: in a file on the website, or in a DNS record.
 *
 * The owner chooses the address, and this server opens it. Without care, an owner could use it
 * to reach our internal network (server-side request forgery). So:
 *   - only https on the normal port, and only names, never numbers such as 10.0.0.5
 *   - every address behind the name must be public
 *   - the connection goes to the address that was checked, so a second DNS answer cannot
 *     send it somewhere else
 *   - redirects are not followed
 *   - at most 5 seconds and 1 kB
 *   - the owner only learns "found" or "not found", never what the server saw
 */
const MAX_BYTES = 1024;
const TIMEOUT_MS = 5_000;

const notPublic = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // also the address where clouds keep their secrets
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  notPublic.addSubnet(network, prefix, 'ipv4');
}
// Parts of the public IPv6 range that can contain another, private address.
for (const [network, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  notPublic.addSubnet(network, prefix, 'ipv6');
}
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !notPublic.check(address, 'ipv4');
  // For IPv6, start from "refused" and allow only the normal public range.
  return version === 6 && publicV6.check(address, 'ipv6') && !notPublic.check(address, 'ipv6');
}

export interface SiteCheckTools {
  addressesOf: (host: string) => Promise<string[]>;
  textRecordsOf: (host: string) => Promise<string[]>;
  readFile: (host: string, address: string, path: string) => Promise<string>;
}

export const FILE_PATH = '/.well-known/rag-chatbot.txt';
export const recordName = (host: string) => `_rag-chatbot.${host}`;

export async function isSiteControlled(
  origin: string,
  token: string,
  tools: SiteCheckTools = realTools,
): Promise<boolean> {
  const url = new URL(origin);
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.port || isIP(host) || !host.includes('.')) return false;

  const [record, file] = await Promise.allSettled([
    tools.textRecordsOf(recordName(host)),
    (async () => {
      const addresses = await tools.addressesOf(host);
      const [first] = addresses;
      if (!first || !addresses.every(isPublicAddress)) return '';
      return tools.readFile(host, first, FILE_PATH);
    })(),
  ]);
  return (
    (record.status === 'fulfilled' && record.value.includes(token)) ||
    (file.status === 'fulfilled' && file.value.trim() === token)
  );
}

/** Reads a small text file over https from exactly one address. */
export function readSmallFile(
  host: string,
  address: string,
  path: string,
  { port = 443, ca }: { port?: number; ca?: string } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const stop = (reason: string) => {
      reject(new Error(reason)); // first, so that a late "end" cannot count as an answer
      call.destroy();
    };
    const call = request(
      {
        host: address,
        port,
        path,
        servername: host, // the certificate must still belong to the website
        headers: { host, 'user-agent': 'rag-chatbot-site-check' },
        agent: false,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(ca ? { ca } : {}),
      },
      (response) => {
        if (response.statusCode !== 200) {
          stop('Not found'); // a redirect ends here too
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) stop('Too large');
          else chunks.push(chunk);
        });
        response.on('end', () => {
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
        response.on('error', reject);
      },
    );
    call.on('error', reject);
    call.end();
  });
}

const withTimeout = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([
    work,
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => {
        reject(new Error('Too slow'));
      }, TIMEOUT_MS).unref();
    }),
  ]);

const realTools: SiteCheckTools = {
  addressesOf: async (host) =>
    (await withTimeout(lookup(host, { all: true }))).map(({ address }) => address),
  textRecordsOf: async (name) =>
    (await withTimeout(resolveTxt(name))).map((parts) => parts.join('')),
  readFile: readSmallFile,
};
