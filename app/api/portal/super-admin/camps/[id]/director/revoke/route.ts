import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';

/**
 * Revoke the camp's active Director. Also deactivates their staff row, so
 * current_staff_role() stops resolving them and every request fails immediately.
 * To reassign: revoke, then create a new Director for the camp. Past roster actions stay in the audit log.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  const body = await request.json().catch(() => ({}));
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) || null : null;

  const { data: dir } = await supabase.from('camp_directors').select('id, staff_id, director_name, camp_label').eq('camp_id', params.id).eq('status', 'active').maybeSingle();
  if (!dir) return NextResponse.json({ error: 'This camp has no active Camp Director.' }, { status: 404 });

  const service = createServiceClient();
  const { error } = await service.from('camp_directors').update({ status: 'revoked', revoked_by: userId, revoked_at: new Date().toISOString(), revoke_reason: reason }).eq('id', dir.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (dir.staff_id) await service.from('users').update({ status: 'inactive' }).eq('id', dir.staff_id);

  await writeAuditLog(supabase, userId, 'camp_director_revoked', 'camp', params.id, { director: dir.director_name, camp: dir.camp_label, reason });
  return NextResponse.json({ success: true });
}
