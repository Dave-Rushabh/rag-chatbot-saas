/** Next.js calls this once, before the server answers any request. */
export async function register() {
  // The check uses Node.js functions, so it is loaded only in the Node.js runtime.
  if (process.env['NEXT_RUNTIME'] === 'nodejs') await import('./instrumentation-node');
}
