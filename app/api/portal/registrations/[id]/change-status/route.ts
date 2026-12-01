import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { getHeldSpots } from '@/lib/queries/held-spots';
import { resequenceWaitlist } from '@/lib/waitlist';
import { createServiceClient } from '@/utils/supabase/service';

export const dynamic = 'force-dynamic';

const STATUSES = ['pending_payment', 'waitlisted', 'payment_submitted', 'confirmed', 'refunded'] as const;
type Status = (typeof STATUSES)[number];

/**
 * Super Admin only: manually move one registration to any other status, with a required reason.
 * No emails are sent. The DB trigger records the status event; the audit row written here carries the reason,
 * and the History panel joins the two. Side fields are kept consistent with the new status (waitlist position,
 * confirmed/refunded stamps, promotion hold).
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const body = await request.json().catch(() => ({}));
    const target = String(body?.status ?? '') as Status;
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const holdSpot = body?.hold_spot === true;
    if (!STATUSES.includes(target)) return NextResponse.json({ error: 'Choose a valid status.' }, { status: 400 });
    if (reason.length < 5) return NextResponse.json({ error: 'Write a reason (at least 5 characters).' }, { status: 400 });
    if (reason.length > 500) return NextResponse.json({ error: 'Reason is too long (500 characters max).' }, { status: 400 });

    const { data: reg, error: fetchError } = await supabase
      .from('registrations')
      .select('id, status, camp_id, camper_name, registration_number, camps(capacity)')
      .eq('id', params.id)
      .maybeSingle();
    if (fetchError) return NextResponse.json({ error: fetchError.message }, { status: 500 });
    if (!reg) return NextResponse.json({ error: 'Registration not found' }, { status: 404 });
    if (reg.status === target) return NextResponse.json({ error: 'It already has that status.' }, { status: 409 });

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: target };

    if (target === 'waitlisted') {
      const { count } = await supabase.from('registrations').select('id', { count: 'exact', head: true }).eq('camp_id', reg.camp_id).eq('status', 'waitlisted');
      patch.waitlist_position = (count ?? 0) + 1;
      patch.promoted_from_waitlist_at = null;
    } else {
      patch.waitlist_position = null;
    }
    if (target === 'pending_payment') patch.promoted_from_waitlist_at = holdSpot ? now : null;
    if (target === 'confirmed') { patch.confirmed_by = userId; patch.confirmed_at = now; }
    if (target !== 'confirmed' && target !== 'refunded') { patch.confirmed_by = null; patch.confirmed_at = null; }
    if (target === 'refunded') { patch.refunded_by = userId; patch.refunded_at = now; patch.refund_reason = reason; }
    else { patch.refunded_by = null; patch.refunded_at = null; patch.refund_reason = null; }

    // Warn (do not block): Super Admin may knowingly go over capacity.
    const camp = Array.isArray((reg as any).camps) ? (reg as any).camps[0] : (reg as any).camps;
    const holds = target === 'payment_submitted' || target === 'confirmed' || (target === 'pending_payment' && holdSpot);
    const heldOthers = holds ? await getHeldSpots(reg.camp_id, reg.id) : 0;
    const overCapacity = holds && camp?.capacity > 0 && heldOthers >= camp.capacity;

    const { error } = await supabase.from('registrations').update(patch).eq('id', reg.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    if (target === 'waitlisted') await resequenceWaitlist(createServiceClient(), reg.camp_id);

    await writeAuditLog(supabase, userId, 'manual_status_change', 'registration', reg.id, {
      camper_name: reg.camper_name, from: reg.status, to: target, reason, hold_spot: target === 'pending_payment' ? holdSpot : undefined, over_capacity: overCapacity || undefined,
    });
    return NextResponse.json({ success: true, from: reg.status, to: target, overCapacity });
  } catch (err) {
    console.error('[change-status]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Unexpected server error' }, { status: 500 });
  }
}
