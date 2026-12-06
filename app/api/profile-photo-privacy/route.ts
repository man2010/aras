import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import {
  deleteOriginalPublicCopies,
  protectProfilePhotoSet,
  replacePhotoReferences,
  restorePrivateProfilePhotos,
} from '@/lib/private-profile-photos';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!supabaseUrl || !anonKey || !token) return NextResponse.json({ error: 'Session requise. Reconnecte-toi puis réessaie.' }, { status: 401 });

  const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return NextResponse.json({ error: 'Session invalide. Reconnecte-toi puis réessaie.' }, { status: 401 });
  const admin = getSupabaseAdmin();
  if (!admin) return NextResponse.json({ error: 'Le service photo est momentanément indisponible.' }, { status: 503 });

  let requestedBlur: unknown;
  try { requestedBlur = (await request.json() as { blur?: unknown }).blur; } catch { /* invalid JSON handled below */ }
  if (typeof requestedBlur !== 'boolean') return NextResponse.json({ error: 'Réglage photo invalide.' }, { status: 400 });

  const { data: profile, error: profileError } = await admin.from('profiles')
    .select('id,photo_url,avatar_urls,blur_profile_photo').eq('id', authData.user.id).maybeSingle();
  if (profileError || !profile) return NextResponse.json({ error: 'Profil introuvable.' }, { status: 404 });
  if (Boolean(profile.blur_profile_photo) === requestedBlur) return NextResponse.json({ ok: true, blur: requestedBlur });

  const urls = Array.from(new Set([profile.photo_url, ...(Array.isArray(profile.avatar_urls) ? profile.avatar_urls : [])]
    .filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url))));
  try {
    const mappings = requestedBlur
      ? await protectProfilePhotoSet(admin, authData.user.id, urls, supabaseUrl)
      : await restorePrivateProfilePhotos(admin, authData.user.id, urls);

    if (!requestedBlur) await replacePhotoReferences(admin, authData.user.id, mappings, false);
    const replace = (url: string | null) => {
      if (!url) return url;
      const mapping = mappings.find((item) => requestedBlur ? item.original_url === url : item.blurred_url === url);
      return mapping ? requestedBlur ? mapping.blurred_url : mapping.original_url : url;
    };
    const nextPhotoUrl = replace(profile.photo_url);
    const nextAvatarUrls = Array.isArray(profile.avatar_urls) ? profile.avatar_urls.map((url: string) => replace(url) ?? url) : [];

    if (requestedBlur) await replacePhotoReferences(admin, authData.user.id, mappings, true);
    const { error: updateError } = await admin.from('profiles').update({
      photo_url: nextPhotoUrl,
      avatar_urls: nextAvatarUrls,
      blur_profile_photo: requestedBlur,
    }).eq('id', authData.user.id);
    if (updateError) {
      if (!requestedBlur) await replacePhotoReferences(admin, authData.user.id, mappings, true);
      throw updateError;
    }
    if (requestedBlur) {
      try { await deleteOriginalPublicCopies(admin, mappings); }
      catch (error) { console.error('[profile-photo-privacy] Public source cleanup deferred:', error instanceof Error ? error.message : 'unknown error'); }
    }
    return NextResponse.json({ ok: true, blur: requestedBlur, photo_url: nextPhotoUrl, avatar_urls: nextAvatarUrls });
  } catch (error) {
    console.error('[profile-photo-privacy] Update failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Le réglage n’a pas pu être appliqué à toutes les photos. Réessaie plus tard.' }, { status: 503 });
  }
}
