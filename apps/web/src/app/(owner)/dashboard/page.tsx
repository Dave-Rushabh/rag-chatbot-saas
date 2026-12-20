import { SignOutButton, UserButton } from '@clerk/nextjs';
import { auth } from '@clerk/nextjs/server';
import release from '../../../../../widget/releases/current.json';
import { Dashboard } from '../../../components/dashboard';
import { Documents } from '../../../components/documents';
import { SignInFrame } from '../../../components/sign-in-frame';
import { loadAccount } from '../../../lib/account';

export default async function DashboardPage() {
  // Checked here, on the server, for every request. A session with a pending task, such as
  // setting up two-factor login, counts as signed out.
  const { isAuthenticated, redirectToSignIn, getToken } = await auth();
  if (!isAuthenticated) return redirectToSignIn();

  const token = await getToken();
  if (!token) return redirectToSignIn();
  const result = await loadAccount(process.env['API_URL'] ?? '', token);

  if (result.status === 'second_factor_required') {
    return (
      <SignInFrame>
        <h1>Two-factor login is needed</h1>
        <p>
          This session did not use your authenticator app. Sign out, then sign in again with your
          code.
        </p>
        <SignOutButton redirectUrl="/sign-in" />
      </SignInFrame>
    );
  }
  if (result.status === 'unavailable') {
    return (
      <SignInFrame>
        <h1>Your account could not be loaded</h1>
        <p>The API did not answer. Reload the page in a minute.</p>
      </SignInFrame>
    );
  }

  const { account } = result;
  if (!account.approved) {
    return (
      <main className="panel">
        <header className="top">
          <h1>Your files</h1>
          <UserButton />
        </header>
        <p className="message">
          Your email address is not on the approved list for this demo, so you cannot upload files
          or ask questions.
        </p>
        <Documents canUpload={false} />
      </main>
    );
  }
  return (
    <Dashboard
      note={
        account.model === 'fake'
          ? 'Test mode: answers come from a simple word search, not from AI.'
          : `Answers are written by ${account.model} and can be wrong. Check the source.`
      }
      info={{
        origin: process.env['WIDGET_ORIGIN'] ?? '',
        demoOrigin: process.env['DEMO_ORIGIN'] || null,
        version: release.version,
        integrity: release.integrity,
      }}
    />
  );
}
