import 'server-only';
import { createServiceClient } from '@/utils/supabase/service';

/** What closing a season will do to Director accounts and leader history (shown before confirming). */
export async function getClosureSummary(seasonId: string) {
  const service = createServiceClient();
  const { data: camps } = await service.from('camps').select('id').eq('season_id', seasonId);
  const campIds = (camps ?? []).map((c: any) => c.id);
  const none = ['00000000-0000-0000-0000-000000000000'];
  const [{ count: directors }, { count: pendingCleanup }, { count: assignments }, { data: assigned }] = await Promise.all([
    service.from('camp_directors').select('id', { count: 'exact', head: true }).in('camp_id', campIds.length ? campIds : none).eq('status', 'active'),
    service.from('camp_directors').select('id', { count: 'exact', head: true }).in('camp_id', campIds.length ? campIds : none).eq('cleanup_pending', true),
    service.from('leader_camp_assignments').select('id', { count: 'exact', head: true }).eq('season_id', seasonId),
    service.from('leader_camp_assignments').select('leader_id').eq('season_id', seasonId).eq('status', 'active'),
  ]);
  return {
    camps: campIds.length,
    activeDirectors: directors ?? 0,
    pendingCleanup: pendingCleanup ?? 0,
    leadersAssigned: new Set((assigned ?? []).map((a: any) => a.leader_id)).size,
    assignmentRecordsPreserved: assignments ?? 0,
  };
}

export type ClosureCleanupResult = { processed: number; deleted: number; failures: { director: string; error: string }[] };

/**
 * Season closure cleanup. Idempotent and retryable:
 *  1. every active Director of the season's camps is revoked (status -> revoked, cleanup_pending = true);
 *  2. each temporary auth account is deleted (the `users` row cascades; every history column
 *     that pointed at it is ON DELETE SET NULL and carries a name snapshot);
 *  3. failures are stored on the row (cleanup_error) and returned — nothing is hidden, and
 *     re-running closure for the same season retries only the leftovers.
 * Leaders, specialties, assignments and audit logs are never touched.
 */
export async function cleanupSeasonDirectors(seasonId: string, actorId: string): Promise<ClosureCleanupResult> {
  const service = createServiceClient();
  const { data: camps } = await service.from('camps').select('id').eq('season_id', seasonId);
  const campIds = (camps ?? []).map((c: any) => c.id);
  const result: ClosureCleanupResult = { processed: 0, deleted: 0, failures: [] };
  if (campIds.length === 0) return result;

  await service.from('camp_directors')
    .update({ status: 'revoked', revoked_by: actorId, revoked_at: new Date().toISOString(), revoke_reason: 'Season closed', cleanup_pending: true })
    .in('camp_id', campIds).eq('status', 'active');

  const { data: pending } = await service.from('camp_directors').select('id, staff_id, director_name').in('camp_id', campIds).eq('cleanup_pending', true);
  for (const d of pending ?? []) {
    result.processed += 1;
    try {
      if (d.staff_id) {
        await service.from('users').update({ status: 'inactive' }).eq('id', d.staff_id); // lock out immediately even if the delete below fails
        const { error } = await service.auth.admin.deleteUser(d.staff_id);
        if (error && !/not.?found/i.test(error.message)) throw new Error(error.message);
      }
      await service.from('camp_directors').update({ cleanup_pending: false, cleanup_error: null, account_deleted_at: new Date().toISOString() }).eq('id', d.id);
      result.deleted += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      await service.from('camp_directors').update({ cleanup_error: message.slice(0, 500) }).eq('id', d.id);
      result.failures.push({ director: d.director_name, error: message });
    }
  }
  return result;
}
