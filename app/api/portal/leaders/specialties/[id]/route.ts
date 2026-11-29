import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';

const COLOR = /^#[0-9a-fA-F]{6}$/;

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  if (typeof body?.name === 'string') { const n = body.name.trim().slice(0, 60); if (n.length < 2) return NextResponse.json({ error: 'Name is too short.' }, { status: 400 }); patch.name = n; }
  if (typeof body?.description === 'string') patch.description = body.description.trim().slice(0, 300) || null;
  if (typeof body?.color === 'string') { if (!COLOR.test(body.color)) return NextResponse.json({ error: 'Invalid color.' }, { status: 400 }); patch.color = body.color; }
  if (typeof body?.is_active === 'boolean') patch.is_active = body.is_active;
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 });
  const { error } = await auth.supabase.from('leader_specialties').update(patch).eq('id', params.id);
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'A specialty with this name already exists.' : error.message }, { status: error.code === '23505' ? 409 : 500 });
  await writeAuditLog(auth.supabase, auth.userId, 'specialty_edited', 'leader_specialty', params.id, { fields: Object.keys(patch) });
  return NextResponse.json({ success: true });
}
