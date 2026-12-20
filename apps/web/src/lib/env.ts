/**
 * Checks the settings when the server starts. Missing Clerk keys stop the website, so it
 * can never run with sign-in switched off. The message names a setting, never its value.
 */
export function findEnvProblems(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  const help = 'See "Set up Clerk" in README.md';

  if (!env['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY']?.startsWith('pk_test_')) {
    problems.push(
      `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY must be a development key (pk_test_...). ${help}`,
    );
  }
  if (!env['CLERK_SECRET_KEY']?.startsWith('sk_test_')) {
    problems.push(`CLERK_SECRET_KEY must be a development key (sk_test_...). ${help}`);
  }
  for (const name of ['API_URL', 'APP_ORIGIN', 'WIDGET_ORIGIN']) {
    if (!URL.canParse(env[name] ?? '')) problems.push(`${name} must be a URL`);
  }
  return problems;
}
