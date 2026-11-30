import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';
import { LEADER_PHOTO_BUCKET } from '@/lib/leaders/server';

export const dynamic = 'force-dynamic';

/**
 * Deletes EVERY leader (plus their assignments/history, notes, specialty links and photos).
 * Super Admin only; body must be { confirm: "DELETE ALL" }. Irreversible.
 */
export async function POST(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  if (auth.role !== 'super_admin') return NextResponse.json({ error: 'Only Super Admin can delete all leaders.' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  if (body?.confirm !== 'DELETE ALL') return NextResponse.json({ error: 'Type DELETE ALL to confirm.' }, { status: 400 });
  try {
    const svc = createServiceClient();
    const { data: all } = await svc.from('leaders').select('id, photo_path');
    const ids = (all ?? []).map((l: any) => l.id as string);
    if (ids.length === 0) return NextResponse.json({ deleted: 0 });
    const { error: aErr } = await svc.from('leader_camp_assignments').delete().in('leader_id', ids);
    if (aErr) return NextResponse.json({ error: aErr.message }, { status: 500 });
    const { error } = await svc.from('leaders').delete().in('id', ids);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const photos = (all ?? []).map((l: any) => l.photo_path).filter(Boolean) as string[];
    if (photos.length) await svc.storage.from(LEADER_PHOTO_BUCKET).remove(photos);
    await writeAuditLog(auth.supabase, auth.userId, 'leaders_deleted_all', 'leader_pool', auth.userId, { deleted: ids.length });
    return NextResponse.json({ deleted: ids.length });
  } catch (err) {
    console.error('[leaders delete-all]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Delete failed' }, { status: 500 });
  }
}
