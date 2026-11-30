import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';

export const dynamic = 'force-dynamic';

/** Assignment history across all camps/seasons (managers). Filters: season, camp, leader, status. */
export async function GET(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const sp = new URL(request.url).searchParams;
  let q = auth.supabase
    .from('leader_camp_assignments')
    .select('id, leader_id, camp_id, season_id, camp_label, status, attendance_type, attendance_start, attendance_end, assigned_by_name, assigned_at, removed_by_name, removed_at, removal_reason, leaders(full_name, leader_number)')
    .order('assigned_at', { ascending: false })
    .limit(500);
  if (sp.get('season')) q = q.eq('season_id', sp.get('season')!);
  if (sp.get('camp')) q = q.eq('camp_id', sp.get('camp')!);
  if (sp.get('leader')) q = q.eq('leader_id', sp.get('leader')!);
  if (sp.get('status') === 'active' || sp.get('status') === 'removed') q = q.eq('status', sp.get('status')!);
  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ history: data ?? [] });
}
