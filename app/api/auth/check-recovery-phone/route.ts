import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { isValidPhone, normalizePhone } from '@/lib/phone';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { allowRecoveryRequest } from '@/lib/auth-recovery-rate-limit';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const body = await request.json() as { phone?: unknown };
    const phone = String(body.phone ?? '').trim();
    if (!isValidPhone(phone)) {
      return NextResponse.json({ error: 'Numéro de téléphone invalide.' }, { status: 400 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
      return NextResponse.json({ error: 'La vérification est momentanément indisponible.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'La vérification est momentanément indisponible.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    if (!await allowRecoveryRequest(admin, request)) {
      return NextResponse.json(
        { ok: true, message: 'Si un compte correspond à ces coordonnées, un code a été envoyé.' },
        { headers: { 'Cache-Control': 'no-store', 'Retry-After': '900' } },
      );
    }

    // Let Supabase Auth handle the OTP lookup and its provider-side limits.
    // Return the same result whether the number exists or not.
    const auth = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    await auth.auth.signInWithOtp({ phone: normalizePhone(phone), options: { shouldCreateUser: false } });
    return NextResponse.json(
      { ok: true, message: 'Si un compte correspond à ces coordonnées, un code a été envoyé.' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json({ error: 'La vérification est momentanément indisponible.' }, { status: 503 });
  }
}
