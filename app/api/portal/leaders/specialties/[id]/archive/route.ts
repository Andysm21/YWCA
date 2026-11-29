import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';

/** Archiving only flips is_active — existing leader associations are kept. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { error } = await auth.supabase.from('leader_specialties').update({ is_active: false }).eq('id', params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await writeAuditLog(auth.supabase, auth.userId, 'specialty_archived', 'leader_specialty', params.id);
  return NextResponse.json({ success: true });
}
