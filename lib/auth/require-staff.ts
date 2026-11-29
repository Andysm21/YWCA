import 'server-only';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/utils/supabase/server';
import { getStaffRole } from '@/lib/auth/get-staff-role';

type RequireStaffResult =
  | { ok: true; supabase: SupabaseClient; userId: string }
  | { ok: false; response: NextResponse };

/**
 * Every Super-Admin-only mutation route calls this first. Verifies the
 * caller server-side via the session cookie + the SECURITY DEFINER
 * current_staff_role() RPC — never trusts anything the client claims.
 *
 * Returns the SAME cookie-authenticated client for the caller to run their
 * mutation with (not a service-role client) — RLS's existing super_admin
 * "full" policies on seasons/camps/news_posts/gallery_images/audit_log
 * already permit everything these routes do, so this check is
 * belt-and-suspenders on top of RLS, not a replacement for it. If this
 * check ever had a bug, RLS still blocks the write.
 */
export async function requireSuperAdmin(): Promise<RequireStaffResult> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  }

  const role = await getStaffRole(supabase);
  if (role !== 'super_admin') {
    return { ok: false, response: NextResponse.json({ error: 'Only Super Admin can perform this action' }, { status: 403 }) };
  }

  return { ok: true, supabase, userId: user.id };
}

/**
 * Same pattern as requireSuperAdmin(), but accepts either staff role —
 * for routes where RLS itself already grants both (news_posts and
 * gallery_images use is_admin(), which is true for admin OR super_admin;
 * see migrations 000009/000010). Only use this where the underlying RLS
 * policy actually matches — seasons/camps stay on requireSuperAdmin()
 * since their RLS is genuinely super_admin-only.
 */
export async function requireStaff(): Promise<RequireStaffResult> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  }

  const role = await getStaffRole(supabase);
  // Camp Directors are staff rows too, but they must NEVER pass the admin-level guard.
  if (role !== 'admin' && role !== 'super_admin') {
    return { ok: false, response: NextResponse.json({ error: 'Only staff can perform this action' }, { status: 403 }) };
  }

  return { ok: true, supabase, userId: user.id };
}

type PoolResult =
  | { ok: true; supabase: SupabaseClient; userId: string; role: 'admin' | 'super_admin' }
  | { ok: false; response: NextResponse };

/**
 * Leaders Pool MANAGERS: Super Admin (implicit) or an Admin with an active
 * leader_pool_permissions row. The permission is re-read from the DB on every
 * request (has_leader_pool_access() RPC), so a revoke takes effect immediately.
 */
export async function requirePoolManager(): Promise<PoolResult> {
  const auth = await requireStaff();
  if (!auth.ok) return auth;
  const role = (await getStaffRole(auth.supabase)) as 'admin' | 'super_admin' | null;
  const { data: allowed } = await auth.supabase.rpc('has_leader_pool_access');
  if (!role || allowed !== true) {
    return { ok: false, response: NextResponse.json({ error: 'You do not have access to the Leaders Pool.' }, { status: 403 }) };
  }
  return { ok: true, supabase: auth.supabase, userId: auth.userId, role };
}

type DirectorResult =
  | { ok: true; supabase: SupabaseClient; userId: string; campId: string }
  | { ok: false; response: NextResponse };

/**
 * Camp Director only. The camp id is resolved SERVER-SIDE from camp_directors
 * (never from the request), and only while the association is active.
 */
export async function requireDirector(): Promise<DirectorResult> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  const role = await getStaffRole(supabase);
  if (role !== 'camp_director') {
    return { ok: false, response: NextResponse.json({ error: 'Camp Directors only' }, { status: 403 }) };
  }
  const { data: campId } = await supabase.rpc('current_director_camp_id');
  if (!campId) {
    return { ok: false, response: NextResponse.json({ error: 'No camp is assigned to your account.' }, { status: 403 }) };
  }
  return { ok: true, supabase, userId: user.id, campId: campId as string };
}

/** Pool readers = managers OR a Director (read-only directory access). */
export async function requirePoolReader(): Promise<
  | { ok: true; supabase: SupabaseClient; userId: string; role: StaffRoleAll; campId: string | null }
  | { ok: false; response: NextResponse }
> {
  const cookieStore = await cookies();
  const supabase = createServerClient(cookieStore);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, response: NextResponse.json({ error: 'Not authenticated' }, { status: 401 }) };
  const role = await getStaffRole(supabase);
  if (role === 'camp_director') {
    const { data: campId } = await supabase.rpc('current_director_camp_id');
    if (!campId) return { ok: false, response: NextResponse.json({ error: 'No camp is assigned to your account.' }, { status: 403 }) };
    return { ok: true, supabase, userId: user.id, role, campId: campId as string };
  }
  const { data: allowed } = await supabase.rpc('has_leader_pool_access');
  if (!role || allowed !== true) {
    return { ok: false, response: NextResponse.json({ error: 'You do not have access to the Leaders Pool.' }, { status: 403 }) };
  }
  return { ok: true, supabase, userId: user.id, role, campId: null };
}
type StaffRoleAll = 'admin' | 'super_admin' | 'camp_director';
