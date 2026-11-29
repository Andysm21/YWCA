import 'server-only';
import { createServiceClient } from '@/utils/supabase/service';
import { getHeldSpots } from '@/lib/queries/held-spots';

/**
 * Camp analytics for a Camp Director: AGGREGATED numbers only. No names, emails, phones,
 * documents, payment proofs or revenue ever leave this function — only counts per status and
 * anonymous breakdowns. campId must come from the server-side Director link.
 */
export async function getDirectorCampAnalytics(campId: string) {
  const service = createServiceClient();
  const { data: rows } = await service
    .from('registrations')
    .select('status, academic_year, tshirt_size, first_time_camper')
    .eq('camp_id', campId);
  const list = (rows ?? []) as any[];
  const byStatus: Record<string, number> = {};
  for (const r of list) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  const attending = list.filter((r) => r.status === 'confirmed' || r.status === 'payment_submitted');
  const tally = (pick: (r: any) => unknown) => {
    const m = new Map<string, number>();
    for (const r of attending) { const k = String(pick(r) ?? '').trim() || '—'; m.set(k, (m.get(k) ?? 0) + 1); }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  };
  const { data: camp } = await service.from('camps').select('capacity').eq('id', campId).maybeSingle();
  const capacity = camp?.capacity ?? 0;
  const filled = await getHeldSpots(campId);
  return {
    capacity,
    filled,
    fillRatePct: capacity > 0 ? Math.round((filled / capacity) * 1000) / 10 : 0,
    statusCounts: byStatus,
    attending: attending.length,
    waitlist: byStatus.waitlisted ?? 0,
    firstTimers: attending.filter((r) => r.first_time_camper).length,
    byGrade: tally((r) => r.academic_year),
    byTshirt: tally((r) => r.tshirt_size),
  };
}
