import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient as createServerClient } from '@/utils/supabase/server';
import { getStaffRole, ROLE_HOME } from '@/lib/auth/get-staff-role';

/** Server-component guard for /portal/admin/leaders/*: Super Admin, or an Admin with an active Leaders Pool permission. */
export async function requirePoolPage() {
  const supabase = createServerClient(await cookies());
  const role = await getStaffRole(supabase);
  if (!role) redirect('/portal/login');
  if (role === 'camp_director') redirect(ROLE_HOME.camp_director);
  const { data } = await supabase.rpc('has_leader_pool_access');
  if (data !== true) redirect(ROLE_HOME[role]);
  return { supabase, role };
}

/** Server-component guard for /portal/director/*: resolves the Director's camp from the DB. */
export async function requireDirectorPage() {
  const supabase = createServerClient(await cookies());
  const role = await getStaffRole(supabase);
  if (!role) redirect('/portal/login');
  if (role !== 'camp_director') redirect(ROLE_HOME[role]);
  const { data: campId } = await supabase.rpc('current_director_camp_id');
  return { supabase, campId: (campId as string | null) ?? null };
}
