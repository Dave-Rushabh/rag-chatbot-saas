import { SignOutButton, UserButton } from '@clerk/nextjs';
import { auth } from '@clerk/nextjs/server';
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
      <>
        <h1>Two-factor login is needed</h1>
        <p>
          This session did not use your authenticator app. Sign out, then sign in again with your
          code.
        </p>
        <SignOutButton redirectUrl="/sign-in" />
      </>
    );
  }
  if (result.status === 'unavailable') {
    return (
      <>
        <h1>Your account could not be loaded</h1>
        <p>The API did not answer. Reload the page in a minute.</p>
      </>
    );
  }

  const { account } = result;
  return (
    <>
      <UserButton />
      <h1>Dashboard</h1>
      <dl>
        <dt>Account</dt>
        <dd>{account.id}</dd>
        <dt>Created</dt>
        <dd>{new Date(account.createdAt).toISOString().slice(0, 10)}</dd>
        <dt>Credits</dt>
        <dd>{account.credits}</dd>
      </dl>
      <p className="muted">Uploading documents arrives in stage 1.</p>
    </>
  );
}
