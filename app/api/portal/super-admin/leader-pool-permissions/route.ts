import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

/** Settings → Feature Access → Leaders Pool: every Admin with their current permission state. */
export async function GET() {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase } = auth;
  const [{ data: admins, error }, { data: perms }] = await Promise.all([
    supabase.from('users').select('id, full_name, email, status').eq('role', 'admin').order('full_name'),
    supabase.from('leader_pool_permissions').select('staff_id, is_active, granted_by_name, granted_at, revoked_at').order('granted_at', { ascending: false }),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const latest = new Map<string, any>();
  for (const p of perms ?? []) if (!latest.has(p.staff_id) || p.is_active) latest.set(p.staff_id, p); // active row wins, else most recent
  return NextResponse.json({
    admins: (admins ?? []).map((a: any) => {
      const p = latest.get(a.id);
      return { id: a.id, full_name: a.full_name, email: a.email, status: a.status, has_access: Boolean(p?.is_active), granted_by: p?.granted_by_name ?? null, granted_at: p?.granted_at ?? null, revoked_at: p && !p.is_active ? p.revoked_at : null };
    }),
  });
}

/** Body: { staff_id, grant: boolean }. Takes effect on the very next request (permission is re-read from the DB each time). */
export async function POST(request: Request) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  const body = await request.json().catch(() => ({}));
  if (typeof body?.staff_id !== 'string' || typeof body?.grant !== 'boolean') return NextResponse.json({ error: 'staff_id and grant are required.' }, { status: 400 });

  const { data: target } = await supabase.from('users').select('id, full_name, role').eq('id', body.staff_id).maybeSingle();
  if (!target || target.role !== 'admin') return NextResponse.json({ error: 'Only Admin accounts can be granted Leaders Pool access (Super Admins always have it).' }, { status: 400 });

  const { data: me } = await supabase.from('users').select('full_name').eq('id', userId).maybeSingle();
  const { data: active } = await supabase.from('leader_pool_permissions').select('id').eq('staff_id', target.id).eq('is_active', true).maybeSingle();

  if (body.grant) {
    if (active) return NextResponse.json({ success: true, unchanged: true });
    const { error } = await supabase.from('leader_pool_permissions').insert({ staff_id: target.id, granted_by: userId, granted_by_name: me?.full_name ?? null });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await writeAuditLog(supabase, userId, 'leader_pool_access_granted', 'user', target.id, { admin: target.full_name });
  } else {
    if (!active) return NextResponse.json({ success: true, unchanged: true });
    const { error } = await supabase.from('leader_pool_permissions').update({ is_active: false, revoked_by: userId, revoked_at: new Date().toISOString() }).eq('id', active.id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    await writeAuditLog(supabase, userId, 'leader_pool_access_revoked', 'user', target.id, { admin: target.full_name });
  }
  return NextResponse.json({ success: true });
}
