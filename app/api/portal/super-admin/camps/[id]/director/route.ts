import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';
import { getSiteUrl } from '@/lib/site-url';
import { isRateLimited } from '@/lib/rate-limit';
import { loadCampMeta } from '@/lib/leaders/assign';

export const dynamic = 'force-dynamic';

/** Current Director of a camp plus previous ones (identity snapshots, so history survives account deletion). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { data, error } = await auth.supabase
    .from('camp_directors')
    .select('id, staff_id, director_name, director_email, status, created_at, revoked_at, revoke_reason, cleanup_pending')
    .eq('camp_id', params.id)
    .order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const rows = data ?? [];
  return NextResponse.json({ current: rows.find((r) => r.status === 'active') ?? null, previous: rows.filter((r) => r.status !== 'active') });
}

/**
 * Super Admin creates the Director's login: Supabase invite email (same flow as admins),
 * `users` row with role camp_director, and the one-camp link. Service-role stays server-side
 * and is only touched after requireSuperAdmin() passed. Rolls back the auth user if a later step fails.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  if (isRateLimited(`create-director:${userId}`, 10, 60 * 60 * 1000)) return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
  if (!/\S+@\S+\.\S+/.test(email)) return NextResponse.json({ error: 'A valid email is required.' }, { status: 400 });
  if (fullName.length < 2 || fullName.length > 200) return NextResponse.json({ error: 'Full name is required.' }, { status: 400 });

  const camp = await loadCampMeta(params.id);
  if (!camp) return NextResponse.json({ error: 'Camp not found.' }, { status: 404 });
  if (camp.seasonStatus === 'closed') return NextResponse.json({ error: 'This season is closed.' }, { status: 409 });

  const { data: existing } = await supabase.from('camp_directors').select('id').eq('camp_id', params.id).eq('status', 'active').maybeSingle();
  if (existing) return NextResponse.json({ error: 'This camp already has an active Camp Director. Revoke them first to assign someone else.' }, { status: 409 });
  const { data: emailTaken } = await supabase.from('users').select('id').ilike('email', email).maybeSingle();
  if (emailTaken) return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });

  const service = createServiceClient();
  const { data: invite, error: inviteError } = await service.auth.admin.inviteUserByEmail(email, { redirectTo: `${getSiteUrl()}/portal/accept-invite` });
  if (inviteError || !invite?.user) {
    return NextResponse.json({ error: inviteError?.message && inviteError.message !== '{}' ? inviteError.message : 'Supabase rejected the invite (check SMTP / whether the email is already registered).' }, { status: inviteError?.status ?? 500 });
  }
  const authId = invite.user.id;
  const label = `${camp.name} · ${camp.seasonLabel}`;

  const { error: userErr } = await service.from('users').insert({ id: authId, email, full_name: fullName, role: 'camp_director', status: 'pending', created_by: userId });
  if (userErr) { await service.auth.admin.deleteUser(authId); return NextResponse.json({ error: `Could not create the staff record: ${userErr.message}` }, { status: 500 }); }

  const { data: link, error: linkErr } = await service
    .from('camp_directors')
    .insert({ staff_id: authId, camp_id: params.id, director_name: fullName, director_email: email, camp_label: label, created_by: userId })
    .select('id')
    .single();
  if (linkErr) {
    await service.from('users').delete().eq('id', authId);
    await service.auth.admin.deleteUser(authId);
    return NextResponse.json({ error: linkErr.code === '23505' ? 'This camp already has an active Camp Director.' : linkErr.message }, { status: linkErr.code === '23505' ? 409 : 500 });
  }

  await writeAuditLog(supabase, userId, 'camp_director_created', 'camp', params.id, { director: fullName, camp: label });
  return NextResponse.json({ director: { id: link.id, director_name: fullName, director_email: email } }, { status: 201 });
}
