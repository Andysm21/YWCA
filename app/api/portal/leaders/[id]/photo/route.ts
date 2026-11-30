import { NextResponse } from 'next/server';
import { Readable } from 'node:stream';
import { requirePoolManager, requirePoolReader } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { driveFileIdFromPhotoPath, DRIVE_PHOTO_PREFIX, removeStoredPhotos } from '@/lib/leaders/server';
import { getDriveFileStream, getOrCreateLeadersFolder, uploadFileToDrive } from '@/lib/google-drive';

export const dynamic = 'force-dynamic';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 4 * 1024 * 1024; // stays under Vercel's 4.5 MB request limit

/**
 * Streams the leader's photo out of Google Drive. Staff-only (Super Admin, authorized Admin, or a Director
 * who can already see this leader through RLS). The ?v=<fileId> query only busts the browser cache on change.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolReader();
  if (!auth.ok) return auth.response;
  const { data: leader } = await auth.supabase.from('leaders').select('photo_path').eq('id', params.id).maybeSingle();
  const fileId = driveFileIdFromPhotoPath(leader?.photo_path);
  if (!fileId) return new NextResponse('Not found', { status: 404 });
  try {
    const { stream, mimeType } = await getDriveFileStream(fileId);
    return new NextResponse(Readable.toWeb(stream) as unknown as ReadableStream, {
      headers: { 'Content-Type': mimeType ?? 'image/jpeg', 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (err) {
    console.error('[leader photo GET]', err);
    return new NextResponse('Photo unavailable', { status: 502 });
  }
}

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded.' }, { status: 400 });
    const ext = TYPES[file.type];
    if (!ext) return NextResponse.json({ error: 'Photo must be a JPG, PNG or WebP image.' }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Photo is too large (max 4 MB).' }, { status: 413 });

    const { data: leader } = await supabase.from('leaders').select('photo_path, leader_number, full_name').eq('id', params.id).maybeSingle();
    if (!leader) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });

    let driveFileId: string;
    try {
      const folderId = await getOrCreateLeadersFolder();
      const safeName = leader.full_name.replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 40);
      ({ driveFileId } = await uploadFileToDrive(folderId, `${leader.leader_number}_${safeName}_${Date.now()}.${ext}`, file.type, Buffer.from(await file.arrayBuffer())));
    } catch (err) {
      console.error('[leader photo drive upload]', err);
      return NextResponse.json({ error: 'Could not upload to Google Drive. Check the Drive connection (Super Admin diagnostics) and try again.' }, { status: 502 });
    }

    const { error } = await supabase.from('leaders').update({ photo_path: `${DRIVE_PHOTO_PREFIX}${driveFileId}`, updated_by: userId }).eq('id', params.id);
    if (error) { await removeStoredPhotos([`${DRIVE_PHOTO_PREFIX}${driveFileId}`]); return NextResponse.json({ error: error.message }, { status: 500 }); }
    await removeStoredPhotos([leader.photo_path]);
    await writeAuditLog(supabase, userId, 'leader_photo_updated', 'leader', params.id);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[leader photo POST]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Upload failed' }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  const { data: leader } = await supabase.from('leaders').select('photo_path').eq('id', params.id).maybeSingle();
  if (!leader) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });
  await supabase.from('leaders').update({ photo_path: null, updated_by: userId }).eq('id', params.id);
  await removeStoredPhotos([leader.photo_path]);
  await writeAuditLog(supabase, userId, 'leader_photo_removed', 'leader', params.id);
  return NextResponse.json({ success: true });
}
