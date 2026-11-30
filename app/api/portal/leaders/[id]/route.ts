import { NextResponse } from 'next/server';
import { requirePoolManager, requirePoolReader } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { loadLeaderCards, loadSeasons, defaultSeasonId } from '@/lib/leaders/server';
import { parseLeader } from '@/lib/leaders/validation';
import { normalizePhone } from '@/lib/leaders/types';
import { createServiceClient } from '@/utils/supabase/service';
import { removeStoredPhotos } from '@/lib/leaders/server';

export const dynamic = 'force-dynamic';

/**
 * Full profile. Managers also get internal notes + the complete assignment history;
 * Directors get the profile only, plus assignment rows for THEIR camp (enforced by RLS).
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolReader();
  if (!auth.ok) return auth.response;
  const { supabase, role } = auth;
  try {
    const seasonParam = new URL(request.url).searchParams.get('season');
    const seasons = await loadSeasons(supabase);
    const seasonId = seasonParam && seasons.some((s) => s.id === seasonParam) ? seasonParam : defaultSeasonId(seasons);
    const cards = await loadLeaderCards(supabase, seasonId);
    const leader = cards.find((c) => c.id === params.id);
    if (!leader) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });

    const { data: history } = await supabase
      .from('leader_camp_assignments')
      .select('id, camp_id, season_id, camp_label, status, attendance_type, attendance_start, attendance_end, assigned_by_name, assigned_at, removed_by_name, removed_at, removal_reason')
      .eq('leader_id', params.id)
      .order('assigned_at', { ascending: false });

    let notes: string | null = null;
    if (role !== 'camp_director') {
      const { data } = await supabase.from('leader_internal_notes').select('notes').eq('leader_id', params.id).maybeSingle();
      notes = data?.notes ?? '';
    }
    return NextResponse.json({ leader, history: history ?? [], internal_notes: notes, seasonId, seasons });
  } catch (err) {
    console.error('[leader GET]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load leader' }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = parseLeader(body, true);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const { data: before } = await supabase.from('leaders').select('*').eq('id', params.id).maybeSingle();
    if (!before) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });

    if (parsed.data.phone && body?.confirm_duplicate !== true) {
      const norm = normalizePhone(parsed.data.phone);
      if (norm !== before.normalized_phone) {
        const { data: dupes } = await supabase.from('leaders').select('id, leader_number, full_name').eq('normalized_phone', norm).neq('id', params.id);
        if (dupes && dupes.length > 0) {
          return NextResponse.json({ error: 'Another leader already has this phone number.', duplicate: true, matches: dupes }, { status: 409 });
        }
      }
    }

    if (Object.keys(parsed.data).length > 0) {
      const { error } = await supabase.from('leaders').update({ ...parsed.data, updated_by: userId }).eq('id', params.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Specialties: replace the set (added ones must be active specialties).
    if (Array.isArray(body?.specialty_ids)) {
      const wanted: string[] = body.specialty_ids.filter((x: unknown) => typeof x === 'string');
      const { data: current } = await supabase.from('leader_specialty_assignments').select('specialty_id').eq('leader_id', params.id);
      const have = new Set((current ?? []).map((r: any) => r.specialty_id));
      const toAdd = wanted.filter((s) => !have.has(s));
      const toRemove = Array.from(have).filter((s) => !wanted.includes(s as string));
      if (toAdd.length) {
        const { data: ok } = await supabase.from('leader_specialties').select('id').in('id', toAdd).eq('is_active', true);
        const okIds = (ok ?? []).map((r: any) => r.id);
        if (okIds.length) await supabase.from('leader_specialty_assignments').insert(okIds.map((sid: string) => ({ leader_id: params.id, specialty_id: sid, assigned_by: userId })));
      }
      if (toRemove.length) await supabase.from('leader_specialty_assignments').delete().eq('leader_id', params.id).in('specialty_id', toRemove as string[]);
    }
    if (typeof body?.internal_notes === 'string') {
      await supabase.from('leader_internal_notes').upsert({ leader_id: params.id, notes: body.internal_notes.trim().slice(0, 4000), updated_by: userId, updated_at: new Date().toISOString() });
    }

    const changed = Object.keys(parsed.data).filter((k) => (parsed.data as any)[k] !== (before as any)[k]);
    await writeAuditLog(supabase, userId, 'leader_edited', 'leader', params.id, { leader_number: before.leader_number, changed_fields: changed, specialties_changed: Array.isArray(body?.specialty_ids), notes_changed: typeof body?.internal_notes === 'string' });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[leader PATCH]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unexpected server error' }, { status: 500 });
  }
}

/**
 * Permanently delete one leader. Leaders with assignment history are blocked (archive them instead)
 * unless the caller is Super Admin and sends ?force=1, which also erases that history.
 */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  try {
    const force = new URL(request.url).searchParams.get('force') === '1' && auth.role === 'super_admin';
    const svc = createServiceClient();
    const { data: leader } = await svc.from('leaders').select('id, leader_number, full_name, photo_path').eq('id', params.id).maybeSingle();
    if (!leader) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });
    const { count } = await svc.from('leader_camp_assignments').select('id', { count: 'exact', head: true }).eq('leader_id', params.id);
    if ((count ?? 0) > 0) {
      if (!force) return NextResponse.json({ error: 'This leader has camp assignment history, so it is kept. Archive instead' + (auth.role === 'super_admin' ? ', or delete anyway to erase the history.' : '.'), hasHistory: true }, { status: 409 });
      await svc.from('leader_camp_assignments').delete().eq('leader_id', params.id);
    }
    const { error } = await svc.from('leaders').delete().eq('id', params.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await removeStoredPhotos([leader.photo_path]);
    await writeAuditLog(auth.supabase, auth.userId, 'leader_deleted', 'leader', params.id, { leader_number: leader.leader_number, full_name: leader.full_name, forced: force });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[leader DELETE]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Delete failed' }, { status: 500 });
  }
}
