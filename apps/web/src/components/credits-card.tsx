import type { CreditsInfo } from './credits';

const WARNINGS: Record<string, string> = {
  empty: 'You have no credits left. Visitors now see a contact form instead of answers.',
  low: 'Less than 20% of your credits are left.',
  expiring: 'Some of your credits expire within 7 days.',
};
export const day = (date: string) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date));
export const number = new Intl.NumberFormat('en-IN');

/** The large number at the top of Home and Credits. */
export function CreditsCard({ info, buyLink }: { info: CreditsInfo; buyLink?: boolean }) {
  const total = info.batches.reduce((sum, batch) => sum + batch.credits, 0);
  const next = info.batches.map(({ expiresAt }) => expiresAt).sort()[0];
  return (
    <section className="card green" aria-label="Your credits">
      <p className="balance">
        <strong>{number.format(info.available)}</strong>
        {total > 0 ? ` of ${number.format(total)} credits left` : ' credits left'}
      </p>
      {total > 0 && <progress aria-label="Credits left" value={info.available} max={total} />}
      {info.warnings.map((warning) => (
        <p key={warning} className="message">
          {WARNINGS[warning]}
        </p>
      ))}
      <div className="row">
        <span>{next ? `First ones end on ${day(next)}` : 'One answer costs one credit'}</span>
        {buyLink && (
          <a className="button" href="#credits">
            Buy credits
          </a>
        )}
      </div>
    </section>
  );
}
