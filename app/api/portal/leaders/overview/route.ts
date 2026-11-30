import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { loadSeasons, defaultSeasonId, loadLeaderCards } from '@/lib/leaders/server';

export const dynamic = 'force-dynamic';

/** Every camp of a season with the leaders assigned to it, plus leaders still unassigned. */
export async function GET(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase } = auth;
  try {
    const seasons = await loadSeasons(supabase);
    const sp = new URL(request.url).searchParams.get('season');
    const seasonId = sp && seasons.some((s) => s.id === sp) ? sp : defaultSeasonId(seasons);
    if (!seasonId) return NextResponse.json({ seasons, seasonId: null, camps: [], unassigned: [], totals: { camps: 0, required: 0, assigned: 0 } });

    const [{ data: camps }, { data: rows }, cards] = await Promise.all([
      supabase.from('camps').select('id, date_start, date_end, capacity, required_leaders, camp_types(name)').eq('season_id', seasonId).order('date_start', { ascending: true }),
      supabase.from('leader_camp_assignments').select('id, camp_id, leader_id, assigned_at, attendance_type, attendance_start, attendance_end').eq('season_id', seasonId).eq('status', 'active').order('assigned_at', { ascending: true }),
      loadLeaderCards(supabase, seasonId),
    ]);
    const byId = new Map(cards.map((c) => [c.id, c]));
    const byCamp = new Map<string, any[]>();
    for (const r of rows ?? []) {
      const l = byId.get(r.leader_id);
      if (!l || !r.camp_id) continue;
      const list = byCamp.get(r.camp_id) ?? [];
      list.push({ assignment_id: r.id, attendance_type: r.attendance_type, attendance_start: r.attendance_start, attendance_end: r.attendance_end, id: l.id, full_name: l.full_name, leader_number: l.leader_number, phone: l.phone, gender: l.gender, age: l.age, photo_url: l.photo_url, specialties: l.specialties, season_count: l.season_count });
      byCamp.set(r.camp_id, list);
    }
    const out = (camps ?? []).map((c: any) => {
      const t = Array.isArray(c.camp_types) ? c.camp_types[0] : c.camp_types;
      const leaders = byCamp.get(c.id) ?? [];
      const required = c.required_leaders ?? 0;
      return {
        id: c.id, name: t?.name ?? 'Camp', date_start: c.date_start, date_end: c.date_end, capacity: c.capacity,
        required, assigned: leaders.length, leaders,
        state: required === 0 ? 'no_target' : leaders.length > required ? 'over' : leaders.length === required ? 'complete' : 'needs_more',
      };
    });
    const unassigned = cards.filter((c) => c.profile_status === 'active' && c.season_count === 0)
      .map((c) => ({ id: c.id, full_name: c.full_name, leader_number: c.leader_number, specialties: c.specialties }));
    return NextResponse.json({
      seasons, seasonId, camps: out, unassigned,
      totals: { camps: out.length, required: out.reduce((a, c) => a + c.required, 0), assigned: out.reduce((a, c) => a + c.assigned, 0) },
    });
  } catch (err) {
    console.error('[leaders overview]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load overview' }, { status: 500 });
  }
}
