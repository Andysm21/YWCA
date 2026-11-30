import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { createServiceClient } from '@/utils/supabase/service';
import { writeAuditLog } from '@/lib/audit';
import { loadLeaderCards } from '@/lib/leaders/server';

const ERRORS: Record<string, [number, string]> = {
  NOT_AUTHENTICATED: [401, 'Not authenticated'],
  FORBIDDEN: [403, 'You are not allowed to do that.'],
  CAMP_NOT_FOUND: [404, 'Camp not found.'],
  SEASON_CLOSED: [409, 'This season is closed — assignments can no longer change.'],
  LEADER_NOT_FOUND: [404, 'Leader not found.'],
  LEADER_NOT_ACTIVE: [409, 'This leader is inactive or archived and cannot be assigned.'],
  ALREADY_ASSIGNED: [409, 'This leader is already assigned to this camp.'],
  LEADER_FULLY_BOOKED: [409, 'This leader already has 2 camps this season (2/2).'],
  ASSIGNMENT_NOT_FOUND: [404, 'Assignment not found.'],
  ALREADY_REMOVED: [409, 'This assignment was already removed.'],
  INVALID_ATTENDANCE: [400, 'Choose Full camp, Weekender or Partial.'],
  INVALID_DATES: [400, 'Enter a valid start and end date for this attendance.'],
  DATES_OUT_OF_RANGE: [400, 'Dates must fall inside the camp dates.'],
};

/** Maps a Postgres RAISE EXCEPTION 'CODE' from the assignment RPCs to a clean HTTP response. */
export function rpcErrorResponse(message: string): NextResponse {
  const code = Object.keys(ERRORS).find((c) => message.includes(c));
  if (code) return NextResponse.json({ error: ERRORS[code][1], code }, { status: ERRORS[code][0] });
  return NextResponse.json({ error: message || 'Assignment failed' }, { status: 500 });
}

export type AttendanceInput = { type?: unknown; start?: unknown; end?: unknown };

/** Pulls attendance fields out of a request body ({ attendance_type, start_date, end_date }). */
export function attendanceFromBody(body: any): AttendanceInput {
  return { type: body?.attendance_type, start: body?.start_date, end: body?.end_date };
}

export async function assignLeader(supabase: SupabaseClient, userId: string, leaderId: string, campId: string, attendance: AttendanceInput) {
  const type = typeof attendance.type === 'string' ? attendance.type : '';
  const iso = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const { data, error } = await supabase.rpc('assign_leader_to_camp', {
    p_leader_id: leaderId, p_camp_id: campId, p_attendance_type: type,
    p_start: type === 'full_camp' ? null : iso(attendance.start), p_end: type === 'full_camp' ? null : iso(attendance.end),
  });
  if (error) return { ok: false as const, response: rpcErrorResponse(error.message) };
  const row = data as any;
  const required = await requiredFor(campId);
  const { count } = await createServiceClient().from('leader_camp_assignments').select('id', { count: 'exact', head: true }).eq('camp_id', campId).eq('status', 'active');
  await writeAuditLog(supabase, userId, 'leader_assigned', 'leader_assignment', row.id, { leader_id: leaderId, camp_id: campId, camp: row.camp_label, season_id: row.season_id, attendance_type: row.attendance_type, attendance_start: row.attendance_start, attendance_end: row.attendance_end });
  return { ok: true as const, assignment: row, overTarget: required > 0 && (count ?? 0) > required };
}

export async function removeAssignment(supabase: SupabaseClient, userId: string, assignmentId: string, reason: string | null) {
  const { data, error } = await supabase.rpc('remove_leader_assignment', { p_assignment_id: assignmentId, p_reason: reason });
  if (error) return { ok: false as const, response: rpcErrorResponse(error.message) };
  const row = data as any;
  await writeAuditLog(supabase, userId, 'leader_removed', 'leader_assignment', assignmentId, { leader_id: row.leader_id, camp_id: row.camp_id, camp: row.camp_label, reason });
  return { ok: true as const, assignment: row };
}

async function requiredFor(campId: string): Promise<number> {
  const { data } = await createServiceClient().from('camps').select('required_leaders').eq('id', campId).maybeSingle();
  return data?.required_leaders ?? 0;
}

/** Camp header facts via the service client; callers must already have verified the camp id (URL for managers, DB for Directors). */
export async function loadCampMeta(campId: string) {
  const { data } = await createServiceClient()
    .from('camps')
    .select('id, slug, season_id, capacity, required_leaders, date_start, date_end, camp_types(name), seasons(id, type, year, status)')
    .eq('id', campId)
    .maybeSingle();
  if (!data) return null;
  const d: any = data;
  const type = Array.isArray(d.camp_types) ? d.camp_types[0] : d.camp_types;
  const season = Array.isArray(d.seasons) ? d.seasons[0] : d.seasons;
  return {
    id: d.id as string,
    slug: d.slug as string,
    seasonId: d.season_id as string,
    name: (type?.name ?? 'Camp') as string,
    seasonLabel: season ? `${season.type === 'winter' ? 'Winter' : 'Summer'} ${season.year}` : '',
    seasonStatus: (season?.status ?? '') as string,
    requiredLeaders: (d.required_leaders ?? 0) as number,
    dateStart: d.date_start as string,
    dateEnd: d.date_end as string,
    capacity: d.capacity as number,
  };
}

/** Active roster of one camp with leader cards (sorted by assignment date). Internal notes are never included. */
export async function loadCampRoster(supabase: SupabaseClient, campId: string, includeRemoved = false) {
  const meta = await loadCampMeta(campId);
  if (!meta) return null;
  let q = supabase
    .from('leader_camp_assignments')
    .select('id, leader_id, status, attendance_type, attendance_start, attendance_end, assigned_by_name, assigned_at, removed_by_name, removed_at, removal_reason')
    .eq('camp_id', campId)
    .order('assigned_at', { ascending: true });
  if (!includeRemoved) q = q.eq('status', 'active');
  const { data: rows } = await q;
  const cards = await loadLeaderCards(supabase, meta.seasonId);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const roster = (rows ?? []).map((r: any) => ({ ...r, leader: byId.get(r.leader_id) ?? null }));
  const assigned = roster.filter((r) => r.status === 'active').length;
  return {
    camp: meta,
    roster,
    assigned,
    required: meta.requiredLeaders,
    remaining: Math.max(0, meta.requiredLeaders - assigned),
    state: meta.requiredLeaders === 0 ? 'no_target' : assigned > meta.requiredLeaders ? 'over' : assigned === meta.requiredLeaders ? 'complete' : 'needs_more',
  };
}
