import { createHmac } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

export async function allowRecoveryRequest(admin: SupabaseClient, request: Request) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return false;

  const forwardedIp = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    || 'unknown';
  const keyHash = createHmac('sha256', secret)
    .update(`aras-auth-recovery-v1:${forwardedIp}`)
    .digest('hex');
  const { data, error } = await admin.rpc('consume_auth_recovery_rate_limit', {
    p_key_hash: keyHash,
    p_limit: forwardedIp === 'unknown' ? 200 : 20,
    p_window_seconds: 900,
  });
  return !error && data === true;
}
