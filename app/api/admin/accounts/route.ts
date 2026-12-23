import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

export const runtime = 'nodejs';
// Amplify Hosting compute has a hard 60s invocation cap. Each deletion request
// now advances one bounded SQL cleanup step and returns before that limit.
export const maxDuration = 60;

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
const STORAGE_BATCH_SIZE = 100;
const LONG_BAN = '876000h';

type Authorization = { admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>; actorId: string } | { response: NextResponse };

async function authorize(request: Request): Promise<Authorization> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token || !SUPABASE_URL || !ANON_KEY) return { response: NextResponse.json({ error: 'Session requise.' }, { status: 401 }) };
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(token);
  if (authError || !user) return { response: NextResponse.json({ error: 'Session invalide.' }, { status: 401 }) };
  const { data: isAdmin, error: roleError } = await client.rpc('is_admin');
  if (roleError || !isAdmin) return { response: NextResponse.json({ error: 'Accès réservé aux administrateurs.' }, { status: 403 }) };
  const admin = getSupabaseAdmin();
  if (!admin) return { response: NextResponse.json({ error: 'Gestion des comptes momentanément indisponible.' }, { status: 503 }) };
  return { admin, actorId: user.id };
}

export async function GET(request: Request) {
  const auth = await authorize(request);
  if (!('admin' in auth)) return auth.response;
  const url = new URL(request.url);
  const search = (url.searchParams.get('search') ?? '').trim().slice(0, 160);
  const status = url.searchParams.get('status') ?? 'all';
  const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1);
  if (!['all', 'active', 'blocked', 'suspended', 'pending_deletion'].includes(status)) {
    return NextResponse.json({ error: 'Filtre de statut invalide.' }, { status: 400 });
  }
  const pageSize = 25;
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: request.headers.get('authorization') ?? '' } },
  });
  const { data, error } = await client.rpc('admin_list_accounts', {
    p_search: search,
    p_status: status,
    p_limit: pageSize,
    p_offset: (page - 1) * pageSize,
  });
  if (error) return NextResponse.json({ error: `Impossible de charger les comptes : ${error.message}` }, { status: 500 });
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const ids = rows.map((row) => String(row.user_id ?? '')).filter(Boolean);
  const { data: deletionRows, error: deletionError } = ids.length
    ? await auth.admin.from('admin_account_deletions').select('user_id,purge_after').in('user_id', ids)
    : { data: [], error: null };
  if (deletionError) return NextResponse.json({ error: 'Impossible de lire les échéances de suppression.' }, { status: 503 });
  const purgeById = new Map((deletionRows ?? []).map((row) => [row.user_id, row.purge_after]));
  return NextResponse.json({
    accounts: rows.map((row) => ({ ...row, deletion_purge_after: purgeById.get(row.user_id) ?? null })),
    total: Number(rows[0]?.total_count ?? 0),
    page,
    pageSize,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function listStoragePaths(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, bucket: string, prefix: string) {
  const paths: string[] = [];
  const walk = async (folder: string) => {
    let offset = 0;
    while (true) {
      const { data, error } = await admin.storage.from(bucket).list(folder, {
        limit: STORAGE_BATCH_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) {
        if (error.message.toLowerCase().includes('not found')) return;
        throw new Error(`Lecture du stockage ${bucket} impossible : ${error.message}`);
      }
      const entries = data ?? [];
      for (const entry of entries) {
        const path = `${folder}/${entry.name}`;
        if (entry.id === null) await walk(path);
        else paths.push(path);
      }
      if (entries.length < STORAGE_BATCH_SIZE) break;
      offset += STORAGE_BATCH_SIZE;
    }
  };
  await walk(prefix);
  return paths;
}

function storagePathFromPublicUrl(value: unknown, bucket: string) {
  if (typeof value !== 'string' || !SUPABASE_URL) return null;
  try {
    const parsed = new URL(value);
    if (parsed.origin !== new URL(SUPABASE_URL).origin) return null;
    const prefix = `/storage/v1/object/public/${bucket}/`;
    if (!parsed.pathname.startsWith(prefix)) return null;
    return decodeURIComponent(parsed.pathname.slice(prefix.length));
  } catch {
    return null;
  }
}

async function removeStoragePaths(admin: NonNullable<ReturnType<typeof getSupabaseAdmin>>, bucket: string, paths: string[]) {
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  for (let index = 0; index < uniquePaths.length; index += STORAGE_BATCH_SIZE) {
    const { error } = await admin.storage.from(bucket).remove(uniquePaths.slice(index, index + STORAGE_BATCH_SIZE));
    if (error) throw new Error(`Suppression des fichiers dans ${bucket} impossible : ${error.message}`);
  }
}

async function scheduleAccountDeletion(auth: Extract<Authorization, { admin: unknown }>, targetId: string) {
  if (targetId === auth.actorId) throw new Error('Vous ne pouvez pas demander la suppression de votre propre compte administrateur.');
  const { data: target, error: targetError } = await auth.admin.auth.admin.getUserById(targetId);
  if (targetError || !target?.user) throw new Error('Ce compte est introuvable ou déjà supprimé.');
  const { data: staff } = await auth.admin.from('admin_roles').select('role').eq('user_id', targetId).maybeSingle();
  if (staff) throw new Error('Les comptes de l’équipe doivent être gérés depuis « Équipe & accès ».');

  const { data: existing, error: existingError } = await auth.admin.from('admin_account_deletions')
    .select('user_id,purge_after').eq('user_id', targetId).maybeSingle();
  if (existingError) throw new Error(`Impossible de lire la demande existante : ${existingError.message}`);
  if (existing?.purge_after) return { scheduled: true, purgeAfter: existing.purge_after };

  const { data: profile, error: profileError } = await auth.admin.from('profiles')
    .select('is_active,is_temporarily_deactivated,admin_suspended_until,admin_suspension_restore_deactivated,admin_suspension_reason')
    .eq('id', targetId).maybeSingle();
  if (profileError) throw new Error(`Impossible de lire le statut du compte : ${profileError.message}`);
  const purgeAfter = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const originalBan = target.user.banned_until ? new Date(target.user.banned_until).toISOString() : null;
  const { error: requestError } = await auth.admin.from('admin_account_deletions').upsert({
    user_id: targetId,
    requested_by: auth.actorId,
    purge_after: purgeAfter,
    original_is_active: profile?.is_active ?? true,
    original_is_temporarily_deactivated: profile?.is_temporarily_deactivated ?? false,
    original_admin_suspended_until: profile?.admin_suspended_until ?? null,
    original_admin_suspension_restore_deactivated: profile?.admin_suspension_restore_deactivated ?? null,
    original_admin_suspension_reason: profile?.admin_suspension_reason ?? null,
    original_auth_banned_until: originalBan,
  }, { onConflict: 'user_id' });
  if (requestError) throw new Error(`La demande de suppression n’a pas pu être enregistrée : ${requestError.message}`);

  const { error: banError } = await auth.admin.auth.admin.updateUserById(targetId, { ban_duration: LONG_BAN });
  if (banError) {
    await auth.admin.from('admin_account_deletions').delete().eq('user_id', targetId);
    throw new Error(`Impossible de verrouiller le compte : ${banError.message}`);
  }
  const { error: lockError } = await auth.admin.from('profiles').update({
    is_active: false, is_temporarily_deactivated: true, is_online: false, admin_deletion_pending: true,
  }).eq('id', targetId);
  if (lockError) {
    await auth.admin.auth.admin.updateUserById(targetId, { ban_duration: originalBan && Date.parse(originalBan) > Date.now() ? `${Math.ceil((Date.parse(originalBan) - Date.now()) / 1000)}s` : 'none' });
    await auth.admin.from('admin_account_deletions').delete().eq('user_id', targetId);
    throw new Error(`Le compte n’a pas pu être verrouillé : ${lockError.message}`);
  }
  await auth.admin.from('account_sessions').delete().eq('user_id', targetId);
  return { scheduled: true, purgeAfter };
}

async function deleteAccount(auth: Extract<Authorization, { admin: unknown }>, targetId: string) {
  if (targetId === auth.actorId) throw new Error('Vous ne pouvez pas supprimer votre propre compte administrateur.');
  const { data: target, error: targetError } = await auth.admin.auth.admin.getUserById(targetId);
  // If a final response was lost after the last cleanup step, a retry should
  // report success rather than turn an already completed erasure into an error.
  if (targetError) {
    if (/not found|user does not exist|404/i.test(targetError.message)) {
      await auth.admin.from('admin_account_deletions').delete().eq('user_id', targetId);
      return true;
    }
    throw new Error(`Impossible de lire le compte à supprimer : ${targetError.message}`);
  }
  if (!target?.user) {
    await auth.admin.from('admin_account_deletions').delete().eq('user_id', targetId);
    return true;
  }
  const { data: staff } = await auth.admin.from('admin_roles').select('role').eq('user_id', targetId).maybeSingle();
  if (staff) throw new Error('Les comptes de l’équipe doivent être gérés depuis « Équipe & accès ».');

  const [
    { data: profile, error: profileError },
    { data: stories, error: storiesError },
    { data: mappings, error: mappingError },
    { data: audits, error: auditError },
    { data: cases, error: caseError },
  ] = await Promise.all([
    auth.admin.from('profiles').select('avatar_urls,photo_url').eq('id', targetId).maybeSingle(),
    auth.admin.from('stories').select('media_url').eq('user_id', targetId),
    auth.admin.from('profile_private_photos').select('original_path,blurred_path').eq('user_id', targetId),
    auth.admin.from('profile_photo_audits').select('photo_url').eq('profile_id', targetId),
    auth.admin.from('profile_photo_enforcement_cases').select('photo_url').eq('profile_id', targetId),
  ]);
  if (profileError || storiesError || mappingError || auditError || caseError) {
    throw new Error('Impossible de recenser tous les fichiers du compte. Rien n’a été supprimé; réessayez.');
  }

  // Make the account inaccessible before touching its files. If any later
  // step fails, the administrator can retry from « Suppression en cours ».
  const { error: pendingRecordError } = await auth.admin.from('admin_account_deletions').upsert({ user_id: targetId, requested_by: auth.actorId }, { onConflict: 'user_id' });
  if (pendingRecordError) throw new Error(`La demande de suppression n’a pas pu être enregistrée : ${pendingRecordError.message}`);
  const { error: banError } = await auth.admin.auth.admin.updateUserById(targetId, { ban_duration: LONG_BAN });
  if (banError) {
    await auth.admin.from('admin_account_deletions').delete().eq('user_id', targetId);
    throw new Error(`Impossible de verrouiller le compte avant suppression : ${banError.message}`);
  }
  const { error: pendingError } = await auth.admin.from('profiles').update({
    is_active: false,
    is_temporarily_deactivated: true,
    is_online: false,
    admin_deletion_pending: true,
  }).eq('id', targetId);
  if (pendingError) throw new Error(`Le compte est verrouillé, mais la préparation de la suppression a échoué : ${pendingError.message}`);
  await auth.admin.from('account_sessions').delete().eq('user_id', targetId);

  const avatarPaths = await listStoragePaths(auth.admin, 'avatars', targetId);
  const privatePaths = await listStoragePaths(auth.admin, 'profile-photos-private', targetId);
  const urlAvatarPaths = [
    ...(profile && Array.isArray(profile.avatar_urls) ? profile.avatar_urls : []),
    profile?.photo_url,
    ...(stories ?? []).map((story) => story.media_url),
    ...(audits ?? []).map((audit) => audit.photo_url),
    ...(cases ?? []).map((photoCase) => photoCase.photo_url),
  ].map((value) => storagePathFromPublicUrl(value, 'avatars')).filter((path): path is string => Boolean(path));
  const mappedPublicPaths = (mappings ?? []).map((mapping) => mapping.blurred_path);
  const mappedPrivatePaths = (mappings ?? []).map((mapping) => mapping.original_path);
  await removeStoragePaths(auth.admin, 'avatars', [...avatarPaths, ...urlAvatarPaths, ...mappedPublicPaths]);
  await removeStoragePaths(auth.admin, 'profile-photos-private', [...privatePaths, ...mappedPrivatePaths]);

  const { data: progress, error: deleteError } = await auth.admin.rpc('admin_delete_user_account_step', {
    p_actor_id: auth.actorId,
    p_target_user_id: targetId,
  });
  if (deleteError) throw new Error(`La suppression reste en cours. L’étape SQL n’a pas abouti : ${deleteError.message}`);
  return Boolean((progress as { done?: boolean } | null)?.done);
}

export async function POST(request: Request) {
  const cronSecret = process.env.ACCOUNT_ERASURE_CRON_SECRET;
  if (cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`) {
    const admin = getSupabaseAdmin();
    if (!admin) return NextResponse.json({ error: 'Service indisponible.' }, { status: 503 });
    const { data: due, error } = await admin.from('admin_account_deletions')
      .select('user_id,requested_by')
      .not('purge_after', 'is', null)
      .lte('purge_after', new Date().toISOString())
      .order('purge_after', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) return NextResponse.json({ error: 'Impossible de lire les suppressions arrivées à échéance.' }, { status: 503 });
    if (!due) return NextResponse.json({ ok: true, processed: false }, { headers: { 'Cache-Control': 'no-store' } });
    try {
      const deleted = await deleteAccount({ admin, actorId: due.requested_by }, due.user_id);
      return NextResponse.json({ ok: true, processed: true, deleted }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      console.error('Échec d’une étape de suppression arrivée à échéance :', error);
      return NextResponse.json({ error: 'La suppression reste en attente et sera retentée automatiquement.' }, { status: 503 });
    }
  }
  const auth = await authorize(request);
  if (!('admin' in auth)) return auth.response;
  let body: { userId?: unknown; action?: unknown; durationHours?: unknown; reason?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Requête invalide.' }, { status: 400 }); }
  const userId = typeof body.userId === 'string' ? body.userId : '';
  const action = typeof body.action === 'string' ? body.action : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return NextResponse.json({ error: 'Identifiant de compte invalide.' }, { status: 400 });
  }

  try {
    if (action === 'delete') {
      const scheduled = await scheduleAccountDeletion(auth, userId);
      return NextResponse.json({ ok: true, ...scheduled }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    if (action === 'restore_delete') {
      const { data: deletion, error: deletionError } = await auth.admin.from('admin_account_deletions')
        .select('original_auth_banned_until').eq('user_id', userId).maybeSingle();
      if (deletionError) throw new Error(`Impossible de lire la demande de suppression : ${deletionError.message}`);
      if (!deletion) return NextResponse.json({ error: 'Aucune suppression en attente pour ce compte.' }, { status: 404 });
      const originalBan = deletion.original_auth_banned_until ? Date.parse(deletion.original_auth_banned_until) : Number.NaN;
      const banDuration = Number.isFinite(originalBan) && originalBan > Date.now() ? `${Math.ceil((originalBan - Date.now()) / 1000)}s` : 'none';
      const { error: unbanError } = await auth.admin.auth.admin.updateUserById(userId, { ban_duration: banDuration });
      if (unbanError) throw new Error(`Impossible de rétablir l’accès au compte : ${unbanError.message}`);
      const { data: restored, error: restoreError } = await auth.admin.rpc('admin_restore_scheduled_account_deletion', {
        p_actor_id: auth.actorId,
        p_target_user_id: userId,
      });
      if (restoreError) throw new Error(`La restauration du compte a échoué : ${restoreError.message}`);
      if (restored !== true) {
        await auth.admin.auth.admin.updateUserById(userId, { ban_duration: LONG_BAN });
        return NextResponse.json({ error: 'Le délai de 24 heures est écoulé. La suppression définitive a commencé.' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, restored: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const { data: target, error: userError } = await auth.admin.auth.admin.getUserById(userId);
    if (userError || !target.user) return NextResponse.json({ error: 'Compte introuvable.' }, { status: 404 });
    const { data: staff } = await auth.admin.from('admin_roles').select('role').eq('user_id', userId).maybeSingle();
    if (staff) return NextResponse.json({ error: 'Les comptes de l’équipe se gèrent dans « Équipe & accès ».' }, { status: 400 });
    const { data: profile, error: profileError } = await auth.admin.from('profiles')
      .select('id,is_active,is_temporarily_deactivated,admin_suspended_until,admin_suspension_restore_deactivated')
      .eq('id', userId).maybeSingle();
    if (profileError) return NextResponse.json({ error: 'Impossible de lire le statut du compte.' }, { status: 503 });
    if (!['block', 'unblock', 'suspend', 'unsuspend'].includes(action)) return NextResponse.json({ error: 'Action inconnue.' }, { status: 400 });

    if (action === 'block') {
      const { error: banError } = await auth.admin.auth.admin.updateUserById(userId, { ban_duration: LONG_BAN });
      if (banError) throw new Error(`Le blocage de connexion a échoué : ${banError.message}`);
      const { error: controlError } = await auth.admin.from('admin_account_controls').upsert({ user_id: userId, blocked: true, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      if (controlError) {
        await auth.admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
        throw new Error(`Le blocage n’a pas pu être enregistré : ${controlError.message}`);
      }
      const { error } = await auth.admin.from('profiles').update({ is_active: false, is_online: false }).eq('id', userId);
      if (error) {
        await auth.admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
        await auth.admin.from('admin_account_controls').delete().eq('user_id', userId);
        throw new Error(`Le blocage a échoué : ${error.message}`);
      }
      await auth.admin.from('account_sessions').delete().eq('user_id', userId);
    } else if (action === 'unblock') {
      const { error } = await auth.admin.from('profiles').update({
        is_active: true,
        is_temporarily_deactivated: profile?.admin_suspended_until
          ? profile.admin_suspension_restore_deactivated ?? false
          : profile?.is_temporarily_deactivated ?? false,
        admin_suspended_until: null,
        admin_suspension_restore_deactivated: null,
        admin_suspension_reason: null,
        is_online: false,
      }).eq('id', userId);
      if (error) throw new Error(`Impossible de réactiver le profil : ${error.message}`);
      const { error: unbanError } = await auth.admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (unbanError) {
        await auth.admin.from('profiles').update({ is_active: false }).eq('id', userId);
        throw new Error(`Le compte reste bloqué car la réactivation de connexion a échoué : ${unbanError.message}`);
      }
      const { data: refreshedUser, error: refreshUserError } = await auth.admin.auth.admin.getUserById(userId);
      if (refreshUserError) throw new Error(`Le statut de connexion n’a pas pu être confirmé : ${refreshUserError.message}`);
      const bannedUntil = refreshedUser.user?.banned_until ? Date.parse(refreshedUser.user.banned_until) : Number.NaN;
      if (Number.isFinite(bannedUntil) && bannedUntil > Date.now()) {
        throw new Error('Supabase indique que le bannissement est encore actif. Réessayez le déblocage.');
      }
      const { error: controlError } = await auth.admin.from('admin_account_controls').delete().eq('user_id', userId);
      if (controlError) throw new Error(`La connexion est rétablie, mais le statut administrateur n’a pas pu être actualisé : ${controlError.message}`);
    } else if (action === 'suspend') {
      if (!profile) throw new Error('La suspension nécessite un profil commencé. Vous pouvez bloquer ou supprimer ce compte.');
      if (profile.is_active === false) throw new Error('Débloquez le compte avant de le suspendre.');
      const durationHours = Number(body.durationHours);
      if (![24, 168, 720].includes(durationHours)) throw new Error('Choisissez une durée de suspension valide.');
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
      const until = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
      const { error: banError } = await auth.admin.auth.admin.updateUserById(userId, { ban_duration: `${durationHours}h` });
      if (banError) throw new Error(`La suspension de connexion a échoué : ${banError.message}`);
      const { error } = await auth.admin.from('profiles').update({
        is_temporarily_deactivated: true,
        is_online: false,
        admin_suspended_until: until,
        admin_suspension_restore_deactivated: profile.is_temporarily_deactivated,
        admin_suspension_reason: reason || null,
      }).eq('id', userId);
      if (error) {
        await auth.admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
        throw new Error(`La suspension a échoué : ${error.message}`);
      }
      await auth.admin.from('account_sessions').delete().eq('user_id', userId);
    } else {
      if (!profile?.admin_suspended_until) throw new Error('Ce compte n’a pas de suspension administrative active.');
      const { error } = await auth.admin.from('profiles').update({
        is_temporarily_deactivated: profile.admin_suspension_restore_deactivated ?? false,
        admin_suspended_until: null,
        admin_suspension_restore_deactivated: null,
        admin_suspension_reason: null,
      }).eq('id', userId);
      if (error) throw new Error(`Impossible de lever la suspension : ${error.message}`);
      const { error: unbanError } = await auth.admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (unbanError) throw new Error(`La suspension du profil est levée, mais la connexion reste bloquée : ${unbanError.message}`);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'L’action sur le compte a échoué.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
