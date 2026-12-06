import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

try { process.loadEnvFile('.env.local'); } catch { /* CI or production environment variables may already be set. */ }

const apply = process.argv.includes('--apply');
if (apply && process.env.CONFIRM_PRIVATE_PHOTO_MIGRATION !== 'YES') {
  throw new Error('Set CONFIRM_PRIVATE_PHOTO_MIGRATION=YES to permit copying files, updating profile URLs, and removing public originals.');
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const bucket = 'avatars';
const privateBucket = 'profile-photos-private';

function parsePublicPath(imageUrl, userId) {
  const parsed = new URL(imageUrl);
  if (parsed.origin !== new URL(url).origin) throw new Error('Unsupported photo origin.');
  const prefix = `/storage/v1/object/public/${bucket}/`;
  if (!parsed.pathname.startsWith(prefix)) throw new Error('Unsupported photo bucket.');
  const path = decodeURIComponent(parsed.pathname.slice(prefix.length));
  if (!path.startsWith(`${userId}/`) || path.includes('..')) throw new Error('Invalid owner path.');
  return path;
}

async function makeMapping(userId, originalUrl) {
  const { data: existing, error: findError } = await admin.from('profile_private_photos')
    .select('user_id,original_url,original_path,blurred_url,blurred_path')
    .eq('user_id', userId).eq('original_url', originalUrl).maybeSingle();
  if (findError) throw findError;
  if (existing) return existing;
  const { data: alreadyBlurred, error: blurredLookupError } = await admin.from('profile_private_photos')
    .select('user_id,original_url,original_path,blurred_url,blurred_path')
    .eq('user_id', userId).eq('blurred_url', originalUrl).maybeSingle();
  if (blurredLookupError) throw blurredLookupError;
  if (alreadyBlurred) return alreadyBlurred;
  const sourcePath = parsePublicPath(originalUrl, userId);
  const { data: file, error: downloadError } = await admin.storage.from(bucket).download(sourcePath);
  if (downloadError || !file) throw downloadError ?? new Error('Could not download source photo.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
  if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('Unsupported image format.');
  const extension = metadata.format === 'jpeg' ? 'jpg' : metadata.format;
  const originalPath = `${userId}/${crypto.randomUUID()}.${extension}`;
  const blurredPath = `${userId}/blurred-${crypto.randomUUID()}.jpg`;
  if (!apply) return { user_id: userId, original_url: originalUrl, original_path: originalPath, blurred_url: '', blurred_path: blurredPath, _dryRunPath: sourcePath };
  const blurred = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate().resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .blur(24).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const { error: privateError } = await admin.storage.from(privateBucket).upload(originalPath, bytes, {
    contentType: `image/${metadata.format}`, cacheControl: '31536000', upsert: false,
  });
  if (privateError) throw privateError;
  const { error: blurredError } = await admin.storage.from(bucket).upload(blurredPath, blurred, {
    contentType: 'image/jpeg', cacheControl: '3600', upsert: false,
  });
  if (blurredError) {
    await admin.storage.from(privateBucket).remove([originalPath]);
    throw blurredError;
  }
  const blurredUrl = admin.storage.from(bucket).getPublicUrl(blurredPath).data.publicUrl;
  const mapping = { user_id: userId, original_url: originalUrl, original_path: originalPath, blurred_url: blurredUrl, blurred_path: blurredPath };
  const { error: insertError } = await admin.from('profile_private_photos').insert(mapping);
  if (insertError) {
    await admin.storage.from(bucket).remove([blurredPath]);
    await admin.storage.from(privateBucket).remove([originalPath]);
    throw insertError;
  }
  return mapping;
}

async function replaceModerationReferences(userId, mappings) {
  for (const mapping of mappings) {
    const [{ data: audits, error: auditError }, { data: cases, error: caseError }] = await Promise.all([
      admin.from('profile_photo_audits').select('id').eq('profile_id', userId).eq('photo_url', mapping.original_url),
      admin.from('profile_photo_enforcement_cases').select('id').eq('profile_id', userId).eq('photo_url', mapping.original_url),
    ]);
    if (auditError && auditError.code !== '42P01') throw auditError;
    if (caseError && caseError.code !== '42P01') throw caseError;
    for (const audit of audits ?? []) {
      const { error } = await admin.from('profile_photo_audits').update({ photo_url: mapping.blurred_url }).eq('id', audit.id);
      if (error) throw error;
    }
    if (cases?.length) {
      const { error } = await admin.from('profile_photo_enforcement_cases').update({ photo_url: mapping.blurred_url }).eq('profile_id', userId).eq('photo_url', mapping.original_url);
      if (error) throw error;
    }
  }
}

let offset = 0;
let scanned = 0;
let protectedPhotos = 0;
let failed = 0;
for (;;) {
  const { data: profiles, error } = await admin.from('profiles')
    .select('id,photo_url,avatar_urls,blur_profile_photo')
    .eq('blur_profile_photo', true).order('id').range(offset, offset + 99);
  if (error) throw error;
  if (!profiles?.length) break;
  for (const profile of profiles) {
    scanned += 1;
    const urls = Array.from(new Set([profile.photo_url, ...(Array.isArray(profile.avatar_urls) ? profile.avatar_urls : [])]
      .filter((item) => typeof item === 'string' && /^https?:\/\//i.test(item))));
    try {
      const mappings = [];
      for (const imageUrl of urls) mappings.push(await makeMapping(profile.id, imageUrl));
      if (!apply) {
        console.log(`[dry-run] ${profile.id}: ${urls.length} photo(s) would be protected.`);
        protectedPhotos += urls.length;
        continue;
      }
      await replaceModerationReferences(profile.id, mappings);
      const replace = (imageUrl) => mappings.find((item) => item.original_url === imageUrl)?.blurred_url ?? imageUrl;
      const { error: profileUpdateError } = await admin.from('profiles').update({
        photo_url: profile.photo_url ? replace(profile.photo_url) : profile.photo_url,
        avatar_urls: Array.isArray(profile.avatar_urls) ? profile.avatar_urls.map(replace) : [],
      }).eq('id', profile.id);
      if (profileUpdateError) throw profileUpdateError;
      for (const mapping of mappings) {
        const originalPath = parsePublicPath(mapping.original_url, mapping.user_id);
        const { error: removeError } = await admin.storage.from(bucket).remove([originalPath]);
        if (removeError) throw removeError;
      }
      protectedPhotos += urls.length;
      console.log(`[protected] ${profile.id}: ${urls.length} photo(s).`);
    } catch (error) {
      failed += 1;
      console.error(`[failed] ${profile.id}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }
  if (profiles.length < 100) break;
  offset += profiles.length;
}
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', profilesScanned: scanned, photosProcessed: protectedPhotos, profilesFailed: failed }, null, 2));
if (failed) process.exitCode = 1;
