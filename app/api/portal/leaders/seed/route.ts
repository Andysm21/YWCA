import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { DUMMY_LEADERS, DUMMY_TAG, dummyPhone } from '@/lib/leaders/dummy';
import { normalizePhone } from '@/lib/leaders/types';

export const dynamic = 'force-dynamic';

/** Adds 20 clearly-fake test leaders (skips any whose phone already exists, so it is safe to click twice). */
export async function POST() {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const { data: specs } = await supabase.from('leader_specialties').select('id, name').eq('is_active', true);
    const specByName = new Map((specs ?? []).map((s: any) => [s.name.toLowerCase(), s.id as string]));
    let created = 0, skipped = 0;
    for (let i = 0; i < DUMMY_LEADERS.length; i++) {
      const { specialties, ...d } = DUMMY_LEADERS[i];
      const phone = dummyPhone(i);
      const { data: dupe } = await supabase.from('leaders').select('id').eq('normalized_phone', normalizePhone(phone)).maybeSingle();
      if (dupe) { skipped++; continue; }
      const { data: leader, error } = await supabase.from('leaders')
        .insert({ ...d, country: d.location_status === 'egypt' ? 'Egypt' : 'Abroad', city: null, phone, additional_details: `${DUMMY_TAG} Dummy leader for testing.`, created_by: userId, updated_by: userId })
        .select('id').single();
      if (error || !leader) { console.error('[seed leaders]', error); continue; }
      created++;
      const ids = specialties.map((n) => specByName.get(n.toLowerCase())).filter(Boolean) as string[];
      if (ids.length) await supabase.from('leader_specialty_assignments').insert(ids.map((sid) => ({ leader_id: leader.id, specialty_id: sid, assigned_by: userId })));
    }
    await writeAuditLog(supabase, userId, 'leaders_seeded', 'leader_pool', userId, { created, skipped });
    return NextResponse.json({ created, skipped });
  } catch (err) {
    console.error('[seed leaders]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Seeding failed' }, { status: 500 });
  }
}
