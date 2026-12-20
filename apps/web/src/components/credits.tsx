'use client';

import { useReverification } from '@clerk/nextjs';
import { useCallback, useEffect, useState } from 'react';
import { problemOf, send } from '../lib/request';
import { CreditsCard, day, number } from './credits-card';

export interface CreditsInfo {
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

const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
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
    <div className="cards">
      <CreditsCard info={info} />
      <p>
        One answer to a visitor costs one credit. &quot;I don&apos;t know&quot; and your own tests
        are free.
      </p>
      <p role="status" className="message">
        {message}
      </p>
      {info.plans.map((plan) => (
        <section key={plan.id} className="card" aria-label={`${plan.name} plan`}>
          <div className="row">
            <h2>{plan.name}</h2>
            <strong className="price">{rupees(plan.pricePaise)}</strong>
          </div>
          <div className="row">
            <span>
              {number.format(plan.credits)} credits, valid for {plan.validDays} days
            </span>
            <button disabled={busy} onClick={() => void buy(plan)}>
              Buy {plan.name}
            </button>
          </div>
        </section>
      ))}
      <p className="muted">
        {info.provider === 'fake'
          ? 'This is a demo. The payment is simulated and no money moves.'
          : 'Razorpay test mode. Use a test card. No money moves.'}
      </p>

      <section className="card" aria-labelledby="details-title">
        <h2 id="details-title">Details</h2>
        <dl>
          <dt>Used today</dt>
          <dd>{number.format(info.usedToday)}</dd>
          <dt>Used this month</dt>
          <dd>{number.format(info.usedThisMonth)}</dd>
          <dt>Enough for, at the speed of the last 7 days</dt>
          <dd>
            {info.daysLeft === null ? 'Not used yet' : `${number.format(info.daysLeft)} days`}
          </dd>
        </dl>
        <h3>Your credits</h3>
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
        <p className="muted">Days are counted in UTC.</p>
      </section>
    </div>
  );
}
