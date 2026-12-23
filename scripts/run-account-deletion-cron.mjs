const baseUrl = process.env.ARAS_APPLICATION_URL?.replace(/\/+$/, '');
const secret = process.env.ACCOUNT_ERASURE_CRON_SECRET;

if (!baseUrl || !secret) {
  throw new Error('ARAS_APPLICATION_URL and ACCOUNT_ERASURE_CRON_SECRET are required.');
}

const deadline = Date.now() + 12 * 60 * 1000;
let steps = 0;
while (Date.now() < deadline) {
  const response = await fetch(`${baseUrl}/api/admin/accounts`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(55_000),
    cache: 'no-store',
  });

  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    throw new Error(`Account deletion job failed (HTTP ${response.status}).`);
  }
  if (!result.processed) {
    console.log(steps ? `Advanced ${steps} due account deletion step(s).` : 'No account deletions are due.');
    break;
  }
  steps += 1;
  if (result.deleted) {
    console.log(`Permanently deleted one account after ${steps} cleanup step(s).`);
    break;
  }
}

if (Date.now() >= deadline) console.log(`Paused after ${steps} cleanup step(s); the next scheduled run will continue.`);
