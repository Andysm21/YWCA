import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { buildLeaderListResponse } from '@/lib/leaders/server';
import { parseLeader } from '@/lib/leaders/validation';
import { normalizePhone } from '@/lib/leaders/types';

export const dynamic = 'force-dynamic';

/** Leaders directory for pool managers (Super Admin / authorized Admin). Filters: see filterLeaders(). */
export async function GET(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json(await buildLeaderListResponse(auth.supabase, new URL(request.url)));
  } catch (err) {
    console.error('[leaders GET]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load leaders' }, { status: 500 });
  }
}

/** Create a leader. A matching phone number WARNS (409 + duplicates) unless confirm_duplicate=true. */
export async function POST(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = parseLeader(body, false);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    if (body?.confirm_duplicate !== true) {
      const { data: dupes } = await supabase.from('leaders').select('id, leader_number, full_name').eq('normalized_phone', normalizePhone(parsed.data.phone!));
      if (dupes && dupes.length > 0) {
        return NextResponse.json({ error: 'A leader with this phone number already exists.', duplicate: true, matches: dupes }, { status: 409 });
      }
    }

    const { data: leader, error } = await supabase
      .from('leaders')
      .insert({ ...parsed.data, created_by: userId, updated_by: userId })
      .select('id, leader_number, full_name')
      .single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const specialtyIds: string[] = Array.isArray(body?.specialty_ids) ? body.specialty_ids.filter((x: unknown) => typeof x === 'string') : [];
    if (specialtyIds.length) {
      await supabase.from('leader_specialty_assignments').insert(specialtyIds.map((sid) => ({ leader_id: leader.id, specialty_id: sid, assigned_by: userId })));
    }
    const notes = typeof body?.internal_notes === 'string' ? body.internal_notes.trim().slice(0, 4000) : '';
    if (notes) await supabase.from('leader_internal_notes').upsert({ leader_id: leader.id, notes, updated_by: userId, updated_at: new Date().toISOString() });

    await writeAuditLog(supabase, userId, 'leader_created', 'leader', leader.id, { leader_number: leader.leader_number, full_name: leader.full_name });
    return NextResponse.json({ leader }, { status: 201 });
  } catch (err) {
    console.error('[leaders POST]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unexpected server error' }, { status: 500 });
  }
}
