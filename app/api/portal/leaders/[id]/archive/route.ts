import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';

/** Leaders are never deleted — their profile_status changes and all history is kept. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  const body = await request.json().catch(() => ({}));
  const next = body?.status === 'inactive' ? 'inactive' : 'archived';
  const { data: before } = await supabase.from('leaders').select('leader_number, full_name, profile_status').eq('id', params.id).maybeSingle();
  if (!before) return NextResponse.json({ error: 'Leader not found' }, { status: 404 });
  const { error } = await supabase.from('leaders').update({ profile_status: next, updated_by: userId }).eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await writeAuditLog(supabase, userId, 'leader_archived', 'leader', params.id, { leader_number: before.leader_number, full_name: before.full_name, before: before.profile_status, after: next });
  return NextResponse.json({ success: true, profile_status: next });
}
