import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { recordEmailResult } from '@/lib/registration-email';
import { sendWaitlistPromotedEmail } from '@/lib/email';
import { getHeldSpots } from '@/lib/queries/held-spots';
import { resequenceWaitlist } from '@/lib/waitlist';
import { createServiceClient } from '@/utils/supabase/service';

export const dynamic = 'force-dynamic';
const MAX_BATCH = 50;

/**
 * Promote the next N people on a camp's waiting list, strictly first-in-line, never past capacity.
 * Each promoted registration becomes pending_payment (holds a spot) and gets the "a spot opened" email with its payment link.
 * Stops early when the camp has no free spots or the waiting list runs out; capacity override stays a
 * per-registration Super Admin action, so it is deliberately not available here.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const body = await request.json().catch(() => ({}));
    const requested = Math.floor(Number(body?.count));
    if (!Number.isFinite(requested) || requested < 1) return NextResponse.json({ error: 'Enter how many people to promote (1 or more).' }, { status: 400 });
    const want = Math.min(requested, MAX_BATCH);

    const { data: camp, error: campError } = await supabase
      .from('camps')
      .select('id, slug, capacity, price_egp, camp_types(name)')
      .eq('id', params.id)
      .maybeSingle();
    if (campError) return NextResponse.json({ error: campError.message }, { status: 500 });
    if (!camp) return NextResponse.json({ error: 'Camp not found' }, { status: 404 });
    const typeRel = (camp as any).camp_types;
    const campName = (Array.isArray(typeRel) ? typeRel[0]?.name : typeRel?.name) ?? 'the camp';

    const held = await getHeldSpots(camp.id);
    const free = Math.max(0, camp.capacity - held);
    if (free <= 0) return NextResponse.json({ error: 'This camp has no free spots. Add spots first, then promote.', spotsFree: 0 }, { status: 409 });

    const take = Math.min(want, free);
    const { data: queue, error: qError } = await supabase
      .from('registrations')
      .select('id, camper_name, parent_email, registration_number, waitlist_position')
      .eq('camp_id', camp.id)
      .eq('status', 'waitlisted')
      .order('waitlist_position', { ascending: true })
      .limit(take);
    if (qError) return NextResponse.json({ error: qError.message }, { status: 500 });
    if (!queue || queue.length === 0) return NextResponse.json({ error: 'Nobody is on the waiting list.' }, { status: 409 });

    const promoted: { id: string; name: string; position: number | null; emailSent: boolean }[] = [];
    for (const reg of queue) {
      // Conditional so a person promoted in another tab meanwhile is not promoted twice.
      const { data: updated, error: updError } = await supabase
        .from('registrations')
        .update({ status: 'pending_payment', waitlist_position: null, promoted_from_waitlist_at: new Date().toISOString() })
        .eq('id', reg.id)
        .eq('status', 'waitlisted')
        .select('id');
      if (updError || !updated || updated.length === 0) continue;

      await writeAuditLog(supabase, userId, 'promote_waitlist', 'registration', reg.id, {
        camper_name: reg.camper_name, out_of_order: false, over_capacity_override: false, bulk: true,
      });

      let emailSent = false;
      try {
        const result = await sendWaitlistPromotedEmail({
          to: reg.parent_email,
          camperName: reg.camper_name,
          registrationNumber: reg.registration_number,
          campName,
          campSlug: camp.slug,
          priceEgp: camp.price_egp ?? 0,
        });
        await recordEmailResult(supabase, reg.id, result);
        emailSent = result.status === 'sent';
      } catch (emailError) {
        console.error('[promote-next] email failed', emailError);
        await recordEmailResult(supabase, reg.id, { status: 'failed', reason: emailError instanceof Error ? emailError.message : 'Unknown error', failureType: 'other' });
      }
      promoted.push({ id: reg.id, name: reg.camper_name, position: reg.waitlist_position, emailSent });
    }

    // Tidy the remaining list (#1, #2, ...) so the next person in line is #1 again.
    await resequenceWaitlist(createServiceClient(), camp.id);

    const { count: remaining } = await supabase.from('registrations').select('id', { count: 'exact', head: true }).eq('camp_id', camp.id).eq('status', 'waitlisted');
    const stoppedBy = requested > promoted.length ? (free < requested ? 'capacity' : 'list') : null;
    return NextResponse.json({
      promoted, requested, spotsFreeBefore: free, remainingWaitlist: remaining ?? 0,
      emailFailures: promoted.filter((p) => !p.emailSent).length, stoppedBy,
    });
  } catch (err) {
    console.error('[promote-next]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unexpected server error' }, { status: 500 });
  }
}
