import { createHmac } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { isValidPhone, normalizePhone } from '@/lib/phone';

async function allowSignupAttempt(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, request: Request, phone: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return false;
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    || 'unknown';
  const keys = [
    { value: `ip:${ip}`, limit: ip === 'unknown' ? 30 : 8 },
    { value: `phone:${phone}`, limit: 3 },
  ];
  for (const item of keys) {
    const keyHash = createHmac('sha256', secret).update(`aras-phone-signup-v1:${item.value}`).digest('hex');
    const { data, error } = await admin.rpc('consume_auth_recovery_rate_limit', {
      p_key_hash: keyHash,
      p_limit: item.limit,
      p_window_seconds: 900,
    });
    if (error || data !== true) return false;
  }
  return true;
}

export async function POST(request: Request) {
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Inscription momentanément indisponible.' }, { status: 503 });

  let body: { phone?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 }); }
  const phone = normalizePhone(typeof body.phone === 'string' ? body.phone : '');
  const password = typeof body.password === 'string' ? body.password : '';
  if (!isValidPhone(phone)) return NextResponse.json({ error: 'Veuillez saisir un numéro de téléphone valide.' }, { status: 400 });
  if (!password) return NextResponse.json({ error: 'Saisissez un mot de passe.' }, { status: 400 });

  if (!await allowSignupAttempt(admin, request, phone)) {
    return NextResponse.json({ error: 'Trop de tentatives d’inscription. Réessayez dans 15 minutes.' }, { status: 429 });
  }

  const { data, error } = await admin.auth.admin.createUser({
    phone,
    password,
    phone_confirm: true,
    user_metadata: { auth_method: 'phone' },
  });
  if (error || !data.user) {
    const duplicate = /already registered|already exists|phone.*taken/i.test(error?.message ?? '');
    const weakPassword = /password.*(short|weak|length|character|compromis|leak)|weak_password|password_too_short/i.test(
      `${error?.code ?? ''} ${error?.message ?? ''}`,
    );
    return NextResponse.json({
      error: duplicate
        ? 'Un compte existe déjà avec ce numéro de téléphone. Connectez-vous plutôt.'
        : weakPassword
          ? 'Supabase refuse ce mot de passe : il doit respecter la longueur minimale configurée dans le projet et ne pas être identifié comme compromis.'
          : 'La création du compte a échoué. Réessayez dans quelques instants.',
    }, { status: duplicate ? 409 : 400 });
  }

  return NextResponse.json({ ok: true }, { status: 201, headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
}
