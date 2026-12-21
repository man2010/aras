import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export async function POST(request: Request) {
  const accessToken = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const admin = getSupabaseAdmin();
  if (!accessToken || !supabaseUrl || !anonKey) return NextResponse.json({ error: 'Session requise.' }, { status: 401 });
  if (!admin) return NextResponse.json({ error: 'Vérification du compte indisponible.' }, { status: 503 });

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await authClient.auth.getUser(accessToken);
  if (authError || !user) return NextResponse.json({ error: 'Session invalide.' }, { status: 401 });

  const { data: profile, error } = await admin.from('profiles')
    .select('is_active,is_temporarily_deactivated,admin_suspended_until,admin_suspension_restore_deactivated,admin_deletion_pending')
    .eq('id', user.id).maybeSingle();
  if (error) return NextResponse.json({ error: 'Vérification du compte impossible.' }, { status: 503 });
  if (!profile) {
    // Administrator and moderator accounts can be staff-only, without a
    // member profile. Keep their authenticated session alive on page reload.
    const { data: staffRole, error: staffError } = await admin.from('admin_roles')
      .select('role')
      .eq('user_id', user.id)
      .in('role', ['admin', 'moderator'])
      .maybeSingle();
    if (staffError) return NextResponse.json({ error: 'Vérification du compte impossible.' }, { status: 503 });
    if (!staffRole) return NextResponse.json({ error: 'Ce compte ne possède plus de profil ARAS.' }, { status: 403 });
    return NextResponse.json({ ok: true, userId: user.id, reactivated: false, staff: true }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  }
  if (profile.is_active === false) return NextResponse.json({ error: 'Votre compte est bloqué. Veuillez contacter le support.' }, { status: 403 });
  if (profile.admin_deletion_pending) return NextResponse.json({ error: 'La suppression de ce compte est en cours.' }, { status: 403 });
  if (profile.admin_suspended_until && new Date(profile.admin_suspended_until).getTime() > Date.now()) {
    return NextResponse.json({ error: 'Votre compte est temporairement suspendu.' }, { status: 403 });
  }

  let temporarilyDeactivated = profile.is_temporarily_deactivated;
  if (profile.admin_suspended_until) {
    temporarilyDeactivated = profile.admin_suspension_restore_deactivated ?? false;
    const { error: restoreError } = await admin.from('profiles').update({
      is_temporarily_deactivated: temporarilyDeactivated,
      admin_suspended_until: null,
      admin_suspension_restore_deactivated: null,
      admin_suspension_reason: null,
    }).eq('id', user.id);
    if (restoreError) return NextResponse.json({ error: 'Impossible de rétablir le compte après sa suspension.' }, { status: 503 });
  }

  if (temporarilyDeactivated) {
    const { error: updateError } = await admin.from('profiles').update({ is_temporarily_deactivated: false }).eq('id', user.id);
    if (updateError) return NextResponse.json({ error: 'La réactivation du compte a échoué.' }, { status: 503 });
  }
  return NextResponse.json({ ok: true, userId: user.id, reactivated: Boolean(temporarilyDeactivated) }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
}
