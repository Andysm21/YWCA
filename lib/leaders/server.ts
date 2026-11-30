import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServiceClient } from '@/utils/supabase/service';
import { ageFromDob, availabilityFor, type LeaderCard, type LeaderSummary, type SeasonOption, type SpecialtyTag } from '@/lib/leaders/types';

export const LEADER_PHOTO_BUCKET = 'leader-photos';
/** photo_path values starting with this prefix point at a Google Drive file id; anything else is a legacy Supabase Storage path. */
export const DRIVE_PHOTO_PREFIX = 'drive:';

export function driveFileIdFromPhotoPath(path: string | null | undefined): string | null {
  return path && path.startsWith(DRIVE_PHOTO_PREFIX) ? path.slice(DRIVE_PHOTO_PREFIX.length) : null;
}

/** Removes a stored photo from wherever it lives (Drive or legacy Supabase bucket). Never throws. */
export async function removeStoredPhotos(paths: (string | null | undefined)[]): Promise<void> {
  const { deleteDriveFile } = await import('@/lib/google-drive');
  const legacy: string[] = [];
  for (const p of paths) {
    if (!p) continue;
    const id = driveFileIdFromPhotoPath(p);
    if (id) await deleteDriveFile(id); else legacy.push(p);
  }
  if (legacy.length) await createServiceClient().storage.from(LEADER_PHOTO_BUCKET).remove(legacy).catch(() => {});
}

export async function loadSeasons(supabase: SupabaseClient): Promise<SeasonOption[]> {
  const { data } = await supabase.from('seasons').select('id, year, type, status').order('year', { ascending: false });
  return (data ?? []).map((s: any) => ({
    id: s.id,
    label: `${s.type === 'winter' ? 'Winter' : 'Summer'} ${s.year}`,
    status: s.status,
  }));
}

/** Season to use when none is picked: the newest open one, else the newest of all. */
export function defaultSeasonId(seasons: SeasonOption[]): string | null {
  return (seasons.find((s) => s.status === 'open') ?? seasons[0])?.id ?? null;
}

async function signedPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (paths.length === 0) return out;
  const { data } = await createServiceClient().storage.from(LEADER_PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
  for (const row of data ?? []) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

/**
 * Loads every leader visible to the caller (RLS decides: managers see all statuses,
 * Directors only active profiles) with specialties, experience and the selected
 * season's assignment count. Pool size is a few hundred at most, so filtering,
 * sorting and paging happen in memory (see filterLeaders).
 */
export async function loadLeaderCards(supabase: SupabaseClient, seasonId: string | null): Promise<LeaderCard[]> {
  const [{ data: leaders, error }, { data: links }, { data: counts }, { data: stats }] = await Promise.all([
    supabase.from('leaders').select('*').order('full_name', { ascending: true }),
    supabase.from('leader_specialty_assignments').select('leader_id, leader_specialties(id, name, color, is_active)'),
    seasonId ? supabase.rpc('leader_assignment_counts', { p_season_id: seasonId }) : Promise.resolve({ data: [] as any[] }),
    supabase.rpc('leader_experience_stats'),
  ]);
  if (error) throw error;

  const specs = new Map<string, SpecialtyTag[]>();
  for (const l of (links ?? []) as any[]) {
    const s = Array.isArray(l.leader_specialties) ? l.leader_specialties[0] : l.leader_specialties;
    if (!s) continue;
    const list = specs.get(l.leader_id) ?? [];
    list.push({ id: s.id, name: s.name, color: s.color });
    specs.set(l.leader_id, list);
  }
  const countBy = new Map<string, number>((counts ?? []).map((c: any) => [c.leader_id, c.active_count]));
  const statBy = new Map<string, any>((stats ?? []).map((s: any) => [s.leader_id, s]));
  const photos = await signedPhotoUrls((leaders ?? []).map((l: any) => l.photo_path).filter((p: string | null) => p && !driveFileIdFromPhotoPath(p)));

  return (leaders ?? []).map((l: any): LeaderCard => {
    const st = statBy.get(l.id);
    const seasonCount = countBy.get(l.id) ?? 0;
    return {
      id: l.id,
      leader_number: l.leader_number,
      full_name: l.full_name,
      photo_url: !l.photo_path ? null : driveFileIdFromPhotoPath(l.photo_path) ? `/api/portal/leaders/${l.id}/photo?v=${encodeURIComponent(driveFileIdFromPhotoPath(l.photo_path)!)}` : photos[l.photo_path] ?? null,
      age: ageFromDob(l.date_of_birth),
      gender: l.gender,
      phone: l.phone,
      date_of_birth: l.date_of_birth,
      city: l.city,
      country: l.country,
      location_status: l.location_status,
      current_status: l.current_status,
      university: l.university,
      faculty: l.faculty,
      major: l.major,
      employer: l.employer,
      job_title: l.job_title,
      additional_details: l.additional_details,
      profile_status: l.profile_status,
      specialties: (specs.get(l.id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      total_camps: st?.total_camps ?? 0,
      total_seasons: st?.total_seasons ?? 0,
      last_assigned_at: st?.last_assigned_at ?? null,
      camp_types: st?.camp_type_names ?? [],
      season_ids: st?.season_ids ?? [],
      season_count: seasonCount,
      availability: availabilityFor(seasonCount),
      created_at: l.created_at,
    };
  });
}

export function summarize(cards: LeaderCard[]): LeaderSummary {
  const active = cards.filter((c) => c.profile_status === 'active');
  return {
    totalActive: active.length,
    availableForSeason: active.filter((c) => c.season_count < 2).length,
    oneAssignment: active.filter((c) => c.season_count === 1).length,
    fullyBooked: active.filter((c) => c.season_count >= 2).length,
    inactive: cards.filter((c) => c.profile_status === 'inactive').length,
  };
}

/**
 * Filter semantics (documented, consistent):
 *  - different filter groups combine with AND
 *  - specialties: `specMode=any` (default) = leader has AT LEAST ONE selected specialty; `all` = has EVERY selected one
 *  - campTypes / seasons: leader has attended AT LEAST ONE of the selected (any)
 *  - search matches name (partial, case-insensitive), phone digits, or leader number
 */
export function filterLeaders(cards: LeaderCard[], sp: URLSearchParams): LeaderCard[] {
  const num = (k: string) => (sp.get(k) && !Number.isNaN(Number(sp.get(k))) ? Number(sp.get(k)) : null);
  const list = (k: string) => (sp.get(k) ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const q = (sp.get('q') ?? '').trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const profile = sp.get('profile') ?? 'active';
  const ageMin = num('ageMin'), ageMax = num('ageMax'), minCamps = num('minCamps'), maxCamps = num('maxCamps');
  const gender = sp.get('gender'), location = sp.get('location'), country = (sp.get('country') ?? '').toLowerCase();
  const city = (sp.get('city') ?? '').toLowerCase(), occupation = sp.get('occupation'), availability = sp.get('availability');
  const specialties = list('specialties'), specAll = sp.get('specMode') === 'all';
  const campTypes = list('campTypes'), seasons = list('seasons');

  return cards.filter((c) => {
    if (profile !== 'all' && c.profile_status !== profile) return false;
    if (q) {
      const hit = c.full_name.toLowerCase().includes(q) || c.leader_number.toLowerCase().includes(q)
        || (qDigits.length >= 3 && c.phone.replace(/\D/g, '').includes(qDigits));
      if (!hit) return false;
    }
    if (ageMin !== null && c.age < ageMin) return false;
    if (ageMax !== null && c.age > ageMax) return false;
    if (gender && c.gender !== gender) return false;
    if (location && c.location_status !== location) return false;
    if (country && c.country.toLowerCase() !== country) return false;
    if (city && (c.city ?? '').toLowerCase() !== city) return false;
    if (occupation && c.current_status !== occupation) return false;
    if (availability && c.availability !== availability) return false;
    if (minCamps !== null && c.total_camps < minCamps) return false;
    if (maxCamps !== null && c.total_camps > maxCamps) return false;
    if (specialties.length) {
      const ids = new Set(c.specialties.map((s) => s.id));
      if (specAll ? !specialties.every((id) => ids.has(id)) : !specialties.some((id) => ids.has(id))) return false;
    }
    if (campTypes.length && !campTypes.some((t) => c.camp_types.includes(t))) return false;
    if (seasons.length && !seasons.some((s) => c.season_ids.includes(s))) return false;
    return true;
  });
}

export function sortLeaders(cards: LeaderCard[], sort: string): LeaderCard[] {
  const by: Record<string, (a: LeaderCard, b: LeaderCard) => number> = {
    name: (a, b) => a.full_name.localeCompare(b.full_name),
    age_asc: (a, b) => a.age - b.age,
    age_desc: (a, b) => b.age - a.age,
    camps_desc: (a, b) => b.total_camps - a.total_camps || a.full_name.localeCompare(b.full_name),
    newest: (a, b) => b.created_at.localeCompare(a.created_at),
    availability: (a, b) => a.season_count - b.season_count || a.full_name.localeCompare(b.full_name),
  };
  return [...cards].sort(by[sort] ?? by.name);
}

/** Shared by the manager and Director list endpoints. */
export async function buildLeaderListResponse(supabase: SupabaseClient, url: URL) {
  const sp = url.searchParams;
  const seasons = await loadSeasons(supabase);
  const seasonId = sp.get('season') && seasons.some((s) => s.id === sp.get('season')) ? sp.get('season') : defaultSeasonId(seasons);
  const all = await loadLeaderCards(supabase, seasonId);
  const filtered = sortLeaders(filterLeaders(all, sp), sp.get('sort') ?? 'name');
  const pageSize = Math.min(60, Math.max(6, parseInt(sp.get('pageSize') ?? '24', 10) || 24));
  const page = Math.max(1, parseInt(sp.get('page') ?? '1', 10) || 1);
  const { data: specialties } = await supabase.from('leader_specialties').select('id, name, color, is_active').order('name');
  const countries = Array.from(new Set(all.map((c) => c.country))).sort();
  const cities = Array.from(new Set(all.map((c) => c.city).filter(Boolean) as string[])).sort();
  const campTypes = Array.from(new Set(all.flatMap((c) => c.camp_types))).sort();
  return {
    seasonId,
    seasons,
    summary: summarize(all),
    total: filtered.length,
    page,
    pageSize,
    leaders: filtered.slice((page - 1) * pageSize, page * pageSize),
    options: { specialties: specialties ?? [], countries, cities, campTypes },
  };
}
