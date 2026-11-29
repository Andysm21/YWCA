import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';

/** Target leader count for a camp (a target, not a cap). Pool managers only; Directors cannot change it. */
export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  const n = Number(body?.required_leaders);
  if (!Number.isInteger(n) || n < 0 || n > 200) return NextResponse.json({ error: 'Enter a whole number between 0 and 200.' }, { status: 400 });
  // camps UPDATE is Super-Admin-only under RLS, so an authorized Admin writes through the service client — only after the pool-manager check above.
  const service = createServiceClient();
  const { data: before } = await service.from('camps').select('required_leaders').eq('id', params.id).maybeSingle();
  if (!before) return NextResponse.json({ error: 'Camp not found' }, { status: 404 });
  const { error } = await service.from('camps').update({ required_leaders: n }).eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await writeAuditLog(auth.supabase, auth.userId, 'camp_required_leaders_changed', 'camp', params.id, { before: before.required_leaders, after: n });
  return NextResponse.json({ success: true, required_leaders: n });
}
