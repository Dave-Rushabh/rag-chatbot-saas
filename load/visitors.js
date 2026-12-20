import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

/**
 * Up to 100 visitors chat at the same time. Each one opens the chat, then asks a question about
 * every 10 to 14 seconds, as a person who reads the answers would. All requests go through the
 * widget server, the API and the database. Only the model is a fake one that waits one second.
 */
const { key, site } = JSON.parse(open('./.target.json'));
const base = __ENV.WIDGET_URL || 'http://127.0.0.1:3002';
const headers = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' };

const answered = new Counter('answered');
const answerTime = new Trend('answer_time', true);

export const options = {
  scenarios: {
    visitors: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 50 },
        { duration: '2m', target: 50 },
        { duration: '30s', target: 100 },
        { duration: '2m', target: 100 },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '20s',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    answer_time: ['p(95)<3000'],
  },
  summaryTrendStats: ['min', 'med', 'p(95)', 'p(99)', 'max'],
};

let token = '';

export default function () {
  // Every visitor has their own address. The widget server accepts it only because the test
  // sets TRUSTED_PROXIES=1.
  const address = `198.18.${Math.floor(__VU / 250)}.${(__VU % 250) + 1}`;
  const params = { headers: { ...headers, 'x-forwarded-for': address } };
  if (!token) {
    const start = http.post(`${base}/api/sessions`, JSON.stringify({ key, site }), {
      ...params,
      tags: { name: 'start' },
    });
    if (!check(start, { 'the chat starts': ({ status }) => status === 200 })) {
      sleep(5);
      return;
    }
    token = start.json('token');
  }
  const list = 1 + Math.floor(Math.random() * 20);
  const line = Math.floor(Math.random() * 100);
  const product = `item${list}x${line} code${line}y${list}`;
  const reply = http.post(
    `${base}/api/questions`,
    JSON.stringify({ question: `What does product ${product} cost?`, history: [] }),
    {
      headers: { ...params.headers, authorization: `Bearer ${token}` },
      tags: { name: 'question' },
    },
  );
  const right = check(reply, {
    'the answer is about the right product': (response) =>
      response.status === 200 && String(response.json('answer')).includes(`${product} `),
  });
  if (right) answered.add(1);
  answerTime.add(reply.timings.duration);
  sleep(10 + Math.random() * 4);
}

export function handleSummary(data) {
  const time = data.metrics.answer_time.values;
  const ms = (name) => `${Math.round(time[name])} ms`;
  const result = {
    answered: data.metrics.answered.values.count,
    failedRate: data.metrics.http_req_failed.values.rate,
    median: ms('med'),
    p95: ms('p(95)'),
    p99: ms('p(99)'),
    slowest: ms('max'),
  };
  return {
    '/load/.result.json': JSON.stringify(result),
    stdout: `${JSON.stringify(result, null, 2)}\n`,
  };
}
