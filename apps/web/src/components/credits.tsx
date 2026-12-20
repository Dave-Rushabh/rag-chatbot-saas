'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState } from 'react';
import { problemOf, send } from '../lib/request';

interface CreditsInfo {
  available: number;
  usedToday: number;
  usedThisMonth: number;
  daysLeft: number | null;
  warnings: string[];
  batches: { source: string; credits: number; remaining: number; expiresAt: string }[];
  payments: { id: string; plan: string; credits: number; pricePaise: number; paidAt: string }[];
  plans: { id: string; name: string; credits: number; pricePaise: number; validDays: number }[];
  provider: 'fake' | 'razorpay';
}

const WARNINGS: Record<string, string> = {
  empty: 'You have no credits left. Visitors now see a contact form instead of answers.',
  low: 'Less than 20% of your credits are left.',
  expiring: 'Some of your credits expire within 7 days.',
};
const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
const day = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));
const number = new Intl.NumberFormat('en-IN');

export function Credits() {
  const [info, setInfo] = useState<CreditsInfo | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const sendVerified = useReverification((path: string, body?: object) =>
    send<{ paymentId: string; url: string | null }>('POST', path, body),
  );

  const load = useCallback(async () => {
    const work = send<CreditsInfo>('GET', '/credits');
    const problem = await problemOf(work);
    if (problem) setMessage(problem);
    else setInfo((await work) as CreditsInfo);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (!info) return <p role="status">{message || 'Loading your credits'}</p>;

  async function buy(plan: CreditsInfo['plans'][number]) {
    setBusy(true);
    setMessage('');
    const work = sendVerified('/payments', { plan: plan.id });
    let problem = await problemOf(work);
    const payment = problem ? null : await work;
    if (payment?.url) {
      window.location.assign(payment.url); // Razorpay's own page
      return;
    }
    if (
      payment?.paymentId &&
      window.confirm(`Test payment: ${rupees(plan.pricePaise)}. No money moves.`)
    ) {
      problem = await problemOf(sendVerified(`/payments/${payment.paymentId}/pay-fake`));
      setMessage(problem || `${number.format(plan.credits)} test credits were added.`);
    } else setMessage(problem);
    await load();
    setBusy(false);
  }

  return (
    <section aria-labelledby="credits-title">
      <h2 id="credits-title">Credits</h2>
      {info.warnings.map((warning) => (
        <p key={warning} className="message">
          {WARNINGS[warning]}
        </p>
      ))}
      <dl>
        <dt>Left</dt>
        <dd>
          <strong>{number.format(info.available)}</strong>
        </dd>
        <dt>Used today</dt>
        <dd>{number.format(info.usedToday)}</dd>
        <dt>Used this month</dt>
        <dd>{number.format(info.usedThisMonth)}</dd>
        <dt>Enough for</dt>
        <dd>
          {info.daysLeft === null
            ? 'No use in the last 7 days'
            : `About ${number.format(info.daysLeft)} days, at the speed of the last 7 days`}
        </dd>
      </dl>
      <p className="muted">
        One answer to a visitor costs one credit. &quot;I don&apos;t know&quot; and your own tests
        are free. Days are counted in UTC.
      </p>
      <ul className="list">
        {info.batches.map((batch, index) => (
          <li key={index}>
            <div>
              {number.format(batch.remaining)} of {number.format(batch.credits)}
              {batch.source === 'free' ? ' free credits' : ' bought credits'}
            </div>
            <div className="muted">Until {day(batch.expiresAt)}</div>
          </li>
        ))}
      </ul>

      <h3>Buy credits</h3>
      <p className="muted">
        {info.provider === 'fake'
          ? 'This is a demo. The payment is simulated and no money moves.'
          : 'Razorpay test mode. Use a test card. No money moves.'}
      </p>
      <ul className="list">
        {info.plans.map((plan) => (
          <li key={plan.id}>
            <div>
              <strong>{plan.name}</strong>
              <div className="muted">
                {number.format(plan.credits)} credits for {rupees(plan.pricePaise)}, valid for{' '}
                {plan.validDays} days
              </div>
            </div>
            <button disabled={busy} aria-label={`Buy ${plan.name}`} onClick={() => void buy(plan)}>
              Buy
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="message">
        {message}
      </p>

      {info.payments.length > 0 && (
        <>
          <h3>Payments</h3>
          <p className="muted">A list for testing. These are not tax invoices.</p>
          <ul className="list">
            {info.payments.map((payment) => (
              <li key={payment.id}>
                <div>
                  {payment.plan}, {number.format(payment.credits)} credits
                </div>
                <div className="muted">
                  {rupees(payment.pricePaise)}, {day(payment.paidAt)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
