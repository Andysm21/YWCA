import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';
import { LEADER_PHOTO_BUCKET } from '@/lib/leaders/server';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 4 * 1024 * 1024; // stays under Vercel's 4.5 MB request limit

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

    const { data: leader } = await supabase.from('leaders').select('photo_path').eq('id', params.id).maybeSingle();
    if (!leader) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });

    const storage = createServiceClient().storage.from(LEADER_PHOTO_BUCKET);
    const path = `${params.id}/${Date.now()}.${ext}`;
    const { error: upErr } = await storage.upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
    if (upErr) return NextResponse.json({ error: upErr.message }, { status: 500 });
    const { error } = await supabase.from('leaders').update({ photo_path: path, updated_by: userId }).eq('id', params.id);
    if (error) { await storage.remove([path]); return NextResponse.json({ error: error.message }, { status: 500 }); }
    if (leader.photo_path) await storage.remove([leader.photo_path]);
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
  if (leader.photo_path) await createServiceClient().storage.from(LEADER_PHOTO_BUCKET).remove([leader.photo_path]);
  await supabase.from('leaders').update({ photo_path: null, updated_by: userId }).eq('id', params.id);
  await writeAuditLog(supabase, userId, 'leader_photo_removed', 'leader', params.id);
  return NextResponse.json({ success: true });
}
