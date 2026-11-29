import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { createServiceClient } from '@/utils/supabase/service';
import { USERNAME_PATTERN, MIN_PASSWORD_LENGTH, normalizeUsername, syntheticEmailForUsername } from '@/lib/auth/username-accounts';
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
 * Super Admin creates the Director's login directly with a username + password (no invite email),
 * same mechanism as direct Admin accounts: synthetic internal auth email, `users` row with role
 * camp_director, and the one-camp link. Service-role stays server-side and is only touched after
 * requireSuperAdmin() passed. Rolls back the auth user if a later step fails.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireSuperAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  if (isRateLimited(`create-director:${userId}`, 10, 60 * 60 * 1000)) return NextResponse.json({ error: 'Too many attempts. Try again later.' }, { status: 429 });

  const body = await request.json().catch(() => ({}));
  const fullName = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
  const usernameRaw = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  const recoveryEmail = typeof body?.recovery_email === 'string' ? body.recovery_email.trim() : '';
  if (fullName.length < 2 || fullName.length > 200) return NextResponse.json({ error: 'Full name is required.' }, { status: 400 });
  if (!USERNAME_PATTERN.test(usernameRaw)) return NextResponse.json({ error: 'Username must be 3-30 characters: letters and numbers, with dots or underscores between them (e.g. kids.director).' }, { status: 400 });
  if (password.length < MIN_PASSWORD_LENGTH) return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` }, { status: 400 });
  if (recoveryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) return NextResponse.json({ error: 'That recovery email is not valid.' }, { status: 400 });

  const camp = await loadCampMeta(params.id);
  if (!camp) return NextResponse.json({ error: 'Camp not found.' }, { status: 404 });
  if (camp.seasonStatus === 'closed') return NextResponse.json({ error: 'This season is closed.' }, { status: 409 });

  const { data: existing } = await supabase.from('camp_directors').select('id').eq('camp_id', params.id).eq('status', 'active').maybeSingle();
  if (existing) return NextResponse.json({ error: 'This camp already has an active Camp Director. Revoke them first to assign someone else.' }, { status: 409 });

  const username = normalizeUsername(usernameRaw);
  const service = createServiceClient();
  const { data: taken } = await service.from('users').select('id').eq('username', username).maybeSingle();
  if (taken) return NextResponse.json({ error: 'That username is already taken.' }, { status: 409 });

  const syntheticEmail = syntheticEmailForUsername(username);
  const { data: created, error: createErr } = await service.auth.admin.createUser({ email: syntheticEmail, password, email_confirm: true });
  if (createErr || !created?.user) {
    return NextResponse.json({ error: createErr?.message || 'Could not create the account.' }, { status: createErr?.status ?? 500 });
  }
  const authId = created.user.id;
  const label = `${camp.name} · ${camp.seasonLabel}`;

  const { error: userErr } = await service.from('users').insert({ id: authId, email: syntheticEmail, full_name: fullName, role: 'camp_director', status: 'active', username, recovery_email: recoveryEmail || null, created_by: userId });
  if (userErr) { await service.auth.admin.deleteUser(authId); return NextResponse.json({ error: `Could not create the staff record: ${userErr.message}` }, { status: 500 }); }

  const { data: link, error: linkErr } = await service
    .from('camp_directors')
    .insert({ staff_id: authId, camp_id: params.id, director_name: fullName, director_email: username, camp_label: label, created_by: userId })
    .select('id')
    .single();
  if (linkErr) {
    await service.from('users').delete().eq('id', authId);
    await service.auth.admin.deleteUser(authId);
    return NextResponse.json({ error: linkErr.code === '23505' ? 'This camp already has an active Camp Director.' : linkErr.message }, { status: linkErr.code === '23505' ? 409 : 500 });
  }

  await writeAuditLog(supabase, userId, 'camp_director_created', 'camp', params.id, { director: fullName, username, camp: label });
  return NextResponse.json({ director: { id: link.id, director_name: fullName, username } }, { status: 201 });
}
