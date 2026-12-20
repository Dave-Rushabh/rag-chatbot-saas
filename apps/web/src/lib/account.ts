export interface Account {
  id: string;
  createdAt: string;
  credits: number;
  /** True when the owner's email is on the approved list for the AI. */
  approved: boolean;
  model: string;
}

export type AccountResult =
  | { status: 'ok'; account: Account }
  | { status: 'second_factor_required' }
  | { status: 'unavailable' };

/** Asks the API for the signed-in owner's account. The API checks the token again. */
export async function loadAccount(apiUrl: string, token: string): Promise<AccountResult> {
  try {
    const response = await fetch(new URL('/v1/me', apiUrl), {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) return { status: 'ok', account: (await response.json()) as Account };
    if (response.status === 403) return { status: 'second_factor_required' };
  } catch {
    // Network problem or time-out. The page shows a short message instead.
  }
  return { status: 'unavailable' };
}
