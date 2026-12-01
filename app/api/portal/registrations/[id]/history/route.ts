import { NextResponse } from 'next/server';
import { requireStaff } from '@/lib/auth/require-staff';
import { createServiceClient } from '@/utils/supabase/service';

export const dynamic = 'force-dynamic';

export type HistoryTone = 'neutral' | 'good' | 'warn' | 'bad';
export type HistoryItem = {
  id: string;
  at: string;
  type: string;
  title: string;
  detail: string | null;
  actor: string | null;
  tone: HistoryTone;
  approximate: boolean;
};

const AUDIT_FOR: Record<string, string> = { promoted: 'promote_waitlist', confirmed: 'confirm_payment', refunded: 'mark_refund' };
const FIELD_LABEL: Record<string, string> = {
  camper_name: 'camper name', date_of_birth: 'date of birth', mobile_phone: 'camper phone', email: 'camper email', school: 'school',
  academic_year: 'academic year', tshirt_size: 't-shirt size', parent_name: 'guardian name', parent_mobile: 'guardian phone',
  alternate_mobile: 'alternate phone', parent_email: 'guardian email', first_time_camper: 'first-time camper',
  emergency_contact_name: 'emergency contact', emergency_contact_number: 'emergency number', medical_condition: 'medical conditions',
  additional_info: 'additional info', bus_pickup: 'bus pickup',
};
const STATUS_NAME: Record<string, string> = { pending_payment: 'Pending payment', waitlisted: 'Waiting list', payment_submitted: 'Payment submitted', confirmed: 'Confirmed', refunded: 'Refunded' };
const DOC_LABEL: Record<string, string> = { certificate: 'birth certificate', payment_screenshot: 'payment screenshot' };

/** Full timeline for one registration: status events (DB trigger) + documents + emails + staff edits. Staff only. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireStaff();
  if (!auth.ok) return auth.response;
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: 'Bad id' }, { status: 400 });
  try {
    const svc = createServiceClient();
    const [events, docs, emails, audit] = await Promise.all([
      svc.from('registration_events').select('*').eq('registration_id', params.id).order('occurred_at', { ascending: true }),
      svc.from('registration_documents').select('id, type, file_name, uploaded_at').eq('registration_id', params.id),
      svc.from('email_send_log').select('id, sent_at, status, failure_reason').eq('registration_id', params.id),
      svc.from('audit_log').select('id, actor_id, action, metadata, created_at').eq('entity_type', 'registration').eq('entity_id', params.id),
    ]);
    // Events table missing = migration not run yet. Say so instead of showing an empty history.
    if (events.error) {
      const missing = /registration_events|does not exist|schema cache/i.test(events.error.message);
      return NextResponse.json({ items: [], needsMigration: missing, error: missing ? null : events.error.message });
    }

    const auditRows = audit.data ?? [];
    const actorIds = Array.from(new Set([...(events.data ?? []).map((e: any) => e.actor_id), ...auditRows.map((a: any) => a.actor_id)].filter(Boolean))) as string[];
    const names: Record<string, string> = {};
    if (actorIds.length) {
      const { data: users } = await svc.from('users').select('id, full_name').in('id', actorIds);
      for (const u of users ?? []) names[u.id] = u.full_name;
    }
    const nameOf = (id: string | null | undefined) => (id ? names[id] ?? 'Staff member' : null);
    const near = (action: string, at: string) => auditRows.find((a: any) => a.action === action && Math.abs(new Date(a.created_at).getTime() - new Date(at).getTime()) < 120_000);

    const items: HistoryItem[] = [];
    for (const e of (events.data ?? []) as any[]) {
      const meta = e.metadata ?? {};
      const a = AUDIT_FOR[e.event_type] ? near(AUDIT_FOR[e.event_type], e.occurred_at) : undefined;
      const actor = nameOf(e.actor_id ?? a?.actor_id);
      let title = e.event_type as string;
      let detail: string | null = null;
      let tone: HistoryTone = 'neutral';
      switch (e.event_type) {
        case 'registered': title = 'Registered'; detail = 'Step 1 form submitted.'; break;
        case 'payment_submitted': title = 'Payment submitted'; detail = 'Documents uploaded. Waiting for staff to confirm.'; tone = 'warn'; break;
        case 'waitlisted':
          title = `Moved to the waiting list${e.waitlist_position ? ` · #${e.waitlist_position}` : ''}`;
          detail = e.from_status === 'payment_submitted' ? 'Was awaiting confirmation.' : 'Camp was full before this registration paid.';
          tone = 'bad'; break;
        case 'position_changed':
          title = `Waiting list position #${e.previous_position ?? '?'} → #${e.waitlist_position ?? '?'}`;
          detail = 'Renumbered by registration time.'; break;
        case 'promoted': {
          title = 'Promoted from the waiting list';
          const m = a?.metadata ?? {};
          const bits = [e.previous_position ? `Was #${e.previous_position}.` : '', m.out_of_order ? `Skipped ahead of #${m.skipped_ahead_of_position ?? '?'}.` : '', m.over_capacity_override ? 'Over-capacity override.' : ''].filter(Boolean);
          detail = bits.join(' ') || 'Now pending payment.'; tone = 'good'; break;
        }
        case 'confirmed': title = 'Payment confirmed'; detail = 'Spot secured.'; tone = 'good'; break;
        case 'refunded': {
          title = 'Refunded';
          const reason = meta.reason ?? a?.metadata?.reason;
          detail = reason ? `Reason: ${reason}` : null; tone = 'bad'; break;
        }
        default: title = `Status: ${e.from_status ?? '—'} → ${e.to_status ?? '—'}`;
      }
      // A Super Admin manual change carries its reason in the audit row written next to the trigger's event.
      const manual = e.to_status ? auditRows.find((x: any) => x.action === 'manual_status_change' && x.metadata?.to === e.to_status && Math.abs(new Date(x.created_at).getTime() - new Date(e.occurred_at).getTime()) < 120_000) : undefined;
      if (manual) {
        const m = manual.metadata ?? {};
        title = `Status changed manually: ${STATUS_NAME[m.from] ?? m.from} → ${STATUS_NAME[m.to] ?? m.to}`;
        detail = [`Reason: ${m.reason}`, m.hold_spot ? 'Holds a spot.' : '', m.over_capacity ? 'Over capacity.' : ''].filter(Boolean).join(' ');
        tone = 'warn';
      }
      items.push({ id: `ev-${e.id}`, at: e.occurred_at, type: manual ? 'manual_status' : e.event_type, title, detail, actor: manual ? nameOf(manual.actor_id) ?? actor : actor, tone, approximate: Boolean(meta.approximate) });
    }

    for (const d of (docs.data ?? []) as any[]) {
      items.push({ id: `doc-${d.id}`, at: d.uploaded_at, type: 'document', title: `Uploaded ${DOC_LABEL[d.type] ?? d.type}`, detail: d.file_name, actor: null, tone: 'neutral', approximate: false });
    }
    for (const m of (emails.data ?? []) as any[]) {
      items.push({ id: `mail-${m.id}`, at: m.sent_at, type: 'email', title: m.status === 'sent' ? 'Email sent to guardian' : 'Email failed', detail: m.status === 'sent' ? null : m.failure_reason, actor: null, tone: m.status === 'sent' ? 'neutral' : 'bad', approximate: false });
    }
    for (const a of auditRows as any[]) {
      if (a.action === 'edit_registration') {
        const keys = Object.keys(a.metadata?.changes ?? {}).map((k) => FIELD_LABEL[k] ?? k.replace(/_/g, ' '));
        items.push({ id: `au-${a.id}`, at: a.created_at, type: 'edited', title: 'Details edited', detail: keys.length ? `Changed: ${keys.join(', ')}` : null, actor: nameOf(a.actor_id), tone: 'neutral', approximate: false });
      } else if (a.action === 'resend_email') {
        items.push({ id: `au-${a.id}`, at: a.created_at, type: 'resend', title: 'Email re-sent by staff', detail: a.metadata?.to ? `To ${a.metadata.to}` : null, actor: nameOf(a.actor_id), tone: 'neutral', approximate: false });
      }
    }

    items.sort((x, y) => new Date(x.at).getTime() - new Date(y.at).getTime());
    return NextResponse.json({ items, needsMigration: false });
  } catch (err) {
    console.error('[registration history]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load history' }, { status: 500 });
  }
}
