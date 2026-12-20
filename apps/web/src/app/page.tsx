import { Icon, Logo, Mascot } from '../components/brand';
import { EXAMPLE_PLANS } from '../lib/example-plans';

const STEPS = [
  ['Feed it your PDFs', 'Price lists, handbooks, return rules.'],
  ['Prove the website is yours', 'One small file or DNS record.'],
  ['Paste one line', 'The chat appears on your site.'],
] as const;

export default function HomePage() {
  return (
    <main className="landing">
      <div className="hero">
        <header className="row">
          <Logo />
          {/* Full page loads on purpose: owner pages have their own security policy. */}
          <a className="button quiet" href="/dashboard">
            Sign in
          </a>
        </header>
        <h1>Plug in. Your website talks back.</h1>
        <p>
          Upload your PDFs and paste one line of code. Plugsy answers your visitors from your own
          documents and shows the page it read.
        </p>
        <a className="button" href="/dashboard">
          Start with 100 free credits
        </a>
      </div>

      <section className="chat" aria-label="Example chat">
        <p className="bubble mine">When are you open on Sunday?</p>
        <div className="turn">
          <Mascot size={44} />
          <div className="bubble">
            <p>On Sunday the shop is open from 11:00 to 16:00.</p>
            <span className="source">
              <Icon name="files" size={16} /> Handbook, page 1
            </span>
          </div>
        </div>
      </section>

      <section aria-labelledby="steps-title">
        <h2 id="steps-title">Three steps, no developer</h2>
        <ol className="steps">
          {STEPS.map(([title, text], index) => (
            <li key={title}>
              <span className="number">{index + 1}</span>
              <span>
                <strong>{title}</strong>
                <br />
                <span className="muted">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="card turn" aria-labelledby="honest-title">
        <Mascot size={64} unsure />
        <div>
          <h2 id="honest-title">It would rather say “I don’t know”</h2>
          <p>If the answer is not in your files, Plugsy says so. That reply is free.</p>
        </div>
      </section>

      <section aria-labelledby="plans-title">
        <h2 id="plans-title">Pay for answers, not seats</h2>
        <ul className="list">
          {EXAMPLE_PLANS.map(({ name, credits, days, rupees }) => (
            <li key={name}>
              <div>
                <strong>{name}</strong>
                <div className="muted">
                  {credits.toLocaleString('en-IN')} credits, {days} days
                </div>
              </div>
              <strong className="price">₹{rupees.toLocaleString('en-IN')}</strong>
            </li>
          ))}
        </ul>
        <p className="muted">
          Plugsy is a portfolio project. The prices are examples, no money moves, and only approved
          email addresses can use it.
        </p>
      </section>
    </main>
  );
}
