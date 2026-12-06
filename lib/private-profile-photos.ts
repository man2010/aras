import 'server-only';

import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';

export type PrivateProfilePhoto = {
  user_id: string;
  original_url: string;
  original_path: string;
  blurred_url: string;
  blurred_path: string;
};

const PUBLIC_BUCKET = 'avatars';
const PRIVATE_BUCKET = 'profile-photos-private';

function publicPathFromUrl(url: string, supabaseUrl: string, userId: string) {
  const source = new URL(url);
  if (source.origin !== new URL(supabaseUrl).origin) throw new Error('La photo ne provient pas du stockage ARAS.');
  const prefix = `/storage/v1/object/public/${PUBLIC_BUCKET}/`;
  if (!source.pathname.startsWith(prefix)) throw new Error('La photo ne provient pas du stockage ARAS.');
  const path = decodeURIComponent(source.pathname.slice(prefix.length));
  if (!path.startsWith(`${userId}/`) || path.includes('..')) throw new Error('Chemin photo invalide.');
  return path;
}

function publicUrl(admin: SupabaseClient, path: string) {
  return admin.storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function protectProfilePhotoSet(admin: SupabaseClient, userId: string, urls: string[], supabaseUrl: string) {
  const uniqueUrls = Array.from(new Set(urls.filter((url) => /^https?:\/\//i.test(url))));
  const mappings: PrivateProfilePhoto[] = [];
  for (const originalUrl of uniqueUrls) {
    const { data: existing, error: mappingError } = await admin.from('profile_private_photos')
      .select('user_id,original_url,original_path,blurred_url,blurred_path')
      .eq('user_id', userId).eq('original_url', originalUrl).maybeSingle();
    if (mappingError) throw mappingError;
    if (existing) {
      mappings.push(existing as PrivateProfilePhoto);
      continue;
    }
    const { data: alreadyBlurred, error: blurredLookupError } = await admin.from('profile_private_photos')
      .select('user_id,original_url,original_path,blurred_url,blurred_path')
      .eq('user_id', userId).eq('blurred_url', originalUrl).maybeSingle();
    if (blurredLookupError) throw blurredLookupError;
    if (alreadyBlurred) {
      mappings.push(alreadyBlurred as PrivateProfilePhoto);
      continue;
    }

    const originalPath = publicPathFromUrl(originalUrl, supabaseUrl, userId);
    const { data: source, error: downloadError } = await admin.storage.from(PUBLIC_BUCKET).download(originalPath);
    if (downloadError || !source) throw downloadError ?? new Error('Photo source unavailable.');
    const originalBytes = new Uint8Array(await source.arrayBuffer());
    const image = sharp(originalBytes, { limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('Format de photo non pris en charge.');

    const originalPrivatePath = `${userId}/${crypto.randomUUID()}.${metadata.format === 'jpeg' ? 'jpg' : metadata.format}`;
    const blurredPath = `${userId}/blurred-${crypto.randomUUID()}.jpg`;
    const blurredBytes = await sharp(originalBytes, { limitInputPixels: 40_000_000 })
      .rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
      .blur(24).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    const privateUpload = await admin.storage.from(PRIVATE_BUCKET).upload(originalPrivatePath, originalBytes, {
      contentType: `image/${metadata.format}`,
      cacheControl: '31536000',
      upsert: false,
    });
    if (privateUpload.error) throw privateUpload.error;
    const blurredUpload = await admin.storage.from(PUBLIC_BUCKET).upload(blurredPath, blurredBytes, {
      contentType: 'image/jpeg',
      cacheControl: '3600',
      upsert: false,
    });
    if (blurredUpload.error) {
      await admin.storage.from(PRIVATE_BUCKET).remove([originalPrivatePath]);
      throw blurredUpload.error;
    }

    const mapping: PrivateProfilePhoto = {
      user_id: userId,
      original_url: originalUrl,
      original_path: originalPrivatePath,
      blurred_url: publicUrl(admin, blurredPath),
      blurred_path: blurredPath,
    };
    const { error: insertError } = await admin.from('profile_private_photos').insert(mapping);
    if (insertError) {
      await admin.storage.from(PUBLIC_BUCKET).remove([blurredPath]);
      await admin.storage.from(PRIVATE_BUCKET).remove([originalPrivatePath]);
      throw insertError;
    }
    mappings.push(mapping);
  }
  return mappings;
}

export async function storeNewPrivateProfilePhoto(admin: SupabaseClient, userId: string, bytes: Uint8Array) {
  const image = sharp(bytes, { limitInputPixels: 40_000_000 });
  const metadata = await image.metadata();
  if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('Format de photo non pris en charge.');
  const extension = metadata.format === 'jpeg' ? 'jpg' : metadata.format;
  const sourcePath = `${userId}/profile-${crypto.randomUUID()}.${extension}`;
  const originalPath = `${userId}/${crypto.randomUUID()}.${extension}`;
  const blurredPath = `${userId}/blurred-${crypto.randomUUID()}.jpg`;
  const blurredBytes = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .blur(24).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const originalUpload = await admin.storage.from(PRIVATE_BUCKET).upload(originalPath, bytes, {
    contentType: `image/${metadata.format}`,
    cacheControl: '31536000',
    upsert: false,
  });
  if (originalUpload.error) throw originalUpload.error;
  const blurredUpload = await admin.storage.from(PUBLIC_BUCKET).upload(blurredPath, blurredBytes, {
    contentType: 'image/jpeg', cacheControl: '3600', upsert: false,
  });
  if (blurredUpload.error) {
    await admin.storage.from(PRIVATE_BUCKET).remove([originalPath]);
    throw blurredUpload.error;
  }
  const mapping: PrivateProfilePhoto = {
    user_id: userId,
    original_url: publicUrl(admin, sourcePath),
    original_path: originalPath,
    blurred_url: publicUrl(admin, blurredPath),
    blurred_path: blurredPath,
  };
  const { error } = await admin.from('profile_private_photos').insert(mapping);
  if (error) {
    await admin.storage.from(PUBLIC_BUCKET).remove([blurredPath]);
    await admin.storage.from(PRIVATE_BUCKET).remove([originalPath]);
    throw error;
  }
  return mapping;
}

export async function restorePrivateProfilePhotos(admin: SupabaseClient, userId: string, urls: string[]) {
  const matching = urls.filter((url) => /^https?:\/\//i.test(url));
  if (!matching.length) return [] as PrivateProfilePhoto[];
  const { data, error } = await admin.from('profile_private_photos')
    .select('user_id,original_url,original_path,blurred_url,blurred_path')
    .eq('user_id', userId).in('blurred_url', matching);
  if (error) throw error;
  const mappings = (data ?? []) as PrivateProfilePhoto[];
  for (const mapping of mappings) {
    const { data: source, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(mapping.original_path);
    if (downloadError || !source) throw downloadError ?? new Error('Photo privée introuvable.');
    const originalPath = publicPathFromUrl(mapping.original_url, process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '', userId);
    const { error: uploadError } = await admin.storage.from(PUBLIC_BUCKET).upload(originalPath, new Uint8Array(await source.arrayBuffer()), {
      contentType: source.type || 'image/jpeg',
      cacheControl: '3600',
      upsert: true,
    });
    if (uploadError) throw uploadError;
  }
  return mappings;
}

export async function replacePhotoReferences(admin: SupabaseClient, userId: string, mappings: PrivateProfilePhoto[], protect: boolean) {
  for (const mapping of mappings) {
    const from = protect ? mapping.original_url : mapping.blurred_url;
    const to = protect ? mapping.blurred_url : mapping.original_url;
    const [{ data: audits, error: auditReadError }, { data: cases, error: caseReadError }] = await Promise.all([
      admin.from('profile_photo_audits').select('id').eq('profile_id', userId).eq('photo_url', from),
      admin.from('profile_photo_enforcement_cases').select('id').eq('profile_id', userId).eq('photo_url', from),
    ]);
    if (auditReadError && auditReadError.code !== '42P01') throw auditReadError;
    if (caseReadError && caseReadError.code !== '42P01') throw caseReadError;
    if (audits?.length) {
      for (const audit of audits) {
        const { error } = await admin.from('profile_photo_audits').update({ photo_url: to }).eq('id', audit.id);
        if (error) throw error;
      }
    }
    if (cases?.length) {
      const { error } = await admin.from('profile_photo_enforcement_cases').update({ photo_url: to }).eq('profile_id', userId).eq('photo_url', from);
      if (error) throw error;
    }
  }
}

export async function deleteOriginalPublicCopies(admin: SupabaseClient, mappings: PrivateProfilePhoto[]) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  const paths = mappings.map((mapping) => publicPathFromUrl(mapping.original_url, supabaseUrl, mapping.user_id));
  if (!paths.length) return;
  const { error } = await admin.storage.from(PUBLIC_BUCKET).remove(paths);
  if (error) throw error;
}

export async function getPrivatePhotoBase64(admin: SupabaseClient, userId: string, blurredUrl: string) {
  const { data: mapping, error } = await admin.from('profile_private_photos')
    .select('original_path').eq('user_id', userId).eq('blurred_url', blurredUrl).maybeSingle();
  if (error) throw error;
  if (!mapping) return null;
  const { data: file, error: downloadError } = await admin.storage.from(PRIVATE_BUCKET).download(mapping.original_path);
  if (downloadError || !file) throw downloadError ?? new Error('Photo privée introuvable.');
  return Buffer.from(await file.arrayBuffer()).toString('base64');
}
