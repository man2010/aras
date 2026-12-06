import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return NextResponse.json({ enabled: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }

  const { data, error } = await admin.from('settings').select('value').eq('key', 'sara_enabled').maybeSingle();
  if (error) {
    return NextResponse.json({ enabled: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }

  return NextResponse.json(
    { enabled: data?.value !== 'false' },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
