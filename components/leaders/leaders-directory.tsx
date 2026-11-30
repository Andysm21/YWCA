'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2, Search, SlidersHorizontal, X, UserPlus, Users, UserCheck, UserMinus, Ban, Archive, ChevronLeft, ChevronRight, LayoutGrid, List, Pencil, Trash2, FileSpreadsheet, Sparkles, MoreHorizontal, Network, Tags, History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatCard } from '@/components/shared/stat-card';
import { LeaderAvatar, SpecialtyChip, AvailabilityPill, LocationLine, occupationLine } from '@/components/leaders/leader-bits';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';
import { AssignToCampDialog } from '@/components/leaders/assign-to-camp-dialog';
import { LeadersImportDialog } from '@/components/leaders/leaders-import-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { LeaderCard, LeaderSummary, SeasonOption } from '@/lib/leaders/types';

type ListResponse = {
  seasonId: string | null; seasons: SeasonOption[]; summary: LeaderSummary; total: number; page: number; pageSize: number;
  leaders: LeaderCard[];
  options: { specialties: { id: string; name: string; color: string; is_active: boolean }[]; countries: string[]; cities: string[]; campTypes: string[] };
};

type Filters = {
  q: string; sort: string; profile: string; gender: string; location: string; occupation: string; availability: string;
  ageMin: string; ageMax: string; minCamps: string; maxCamps: string; specialties: string[]; specMode: 'any' | 'all'; campTypes: string[]; seasons: string[];
};
const EMPTY: Filters = { q: '', sort: 'name', profile: 'active', gender: '', location: '', occupation: '', availability: '', ageMin: '', ageMax: '', minCamps: '', maxCamps: '', specialties: [], specMode: 'any', campTypes: [], seasons: [] };

const selectCls = 'h-9 w-full rounded-xl border border-input bg-background/50 px-2.5 text-sm';

export function LeadersDirectory({
  apiBase, profileBase, manager, superAdmin, fixedSeasonId, assign, compact,
}: {
  apiBase: string;
  profileBase: string;
  /** true for Super Admin / authorized Admin: shows create + specialties + inactive filter */
  manager: boolean;
  /** Super Admin only: shows Delete all */
  superAdmin?: boolean;
  /** lock the season (assignment picker for one camp) */
  fixedSeasonId?: string;
  /** shows an Assign button on each eligible card */
  assign?: { label: string; disabledIds?: Set<string>; busyId?: string | null; onAssign: (l: LeaderCard) => void };
  compact?: boolean;
}) {
  const [filters, setFilters] = React.useState<Filters>(EMPTY);
  const [season, setSeason] = React.useState<string | undefined>(fixedSeasonId);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<ListResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [showFilters, setShowFilters] = React.useState(false);
  const [debouncedQ, setDebouncedQ] = React.useState('');
  const [view, setView] = React.useState<'grid' | 'table'>('grid');
  const [importOpen, setImportOpen] = React.useState(false);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);
  const [assigning, setAssigning] = React.useState<LeaderCard | null>(null);
  const [wipeOpen, setWipeOpen] = React.useState(false);
  const [wipeText, setWipeText] = React.useState('');
  const [toolBusy, setToolBusy] = React.useState(false);
  const [notice, setNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  React.useEffect(() => { try { const v = localStorage.getItem('leaders-view'); if (v === 'grid' || v === 'table') setView(v); } catch { /* ignore */ } }, []);
  const pickView = (v: 'grid' | 'table') => { setView(v); try { localStorage.setItem('leaders-view', v); } catch { /* ignore */ } };

  React.useEffect(() => { const t = setTimeout(() => setDebouncedQ(filters.q), 300); return () => clearTimeout(t); }, [filters.q]);

  const query = React.useMemo(() => {
    const p = new URLSearchParams();
    const f = filters;
    if (debouncedQ.trim()) p.set('q', debouncedQ.trim());
    p.set('sort', f.sort);
    if (manager) p.set('profile', f.profile);
    for (const k of ['gender', 'location', 'occupation', 'availability', 'ageMin', 'ageMax', 'minCamps', 'maxCamps'] as const) if (f[k]) p.set(k, f[k]);
    if (f.specialties.length) { p.set('specialties', f.specialties.join(',')); p.set('specMode', f.specMode); }
    if (f.campTypes.length) p.set('campTypes', f.campTypes.join(','));
    if (f.seasons.length) p.set('seasons', f.seasons.join(','));
    if (season) p.set('season', season);
    p.set('page', String(page));
    p.set('pageSize', compact ? '12' : '24');
    return p.toString();
  }, [filters, debouncedQ, season, page, manager, compact]);

  const reqId = React.useRef(0);
  const load = React.useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}?${query}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load leaders');
      if (id === reqId.current) { setData(json); setError(null); }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e.message : 'Failed to load leaders');
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [apiBase, query]);
  React.useEffect(() => { load(); }, [load]);
  // Reload after an assignment changes counts (parent flips busyId / disabledIds).
  React.useEffect(() => { if (assign && !assign.busyId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [assign?.busyId, assign?.disabledIds]);

  async function tool(url: string, method: string, body?: object, okText?: (j: any) => string) {
    setToolBusy(true); setNotice(null);
    try {
      const r = await fetch(url, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Action failed');
      setNotice({ ok: true, text: okText ? okText(j) : 'Done.' });
      await load();
    } catch (e) { setNotice({ ok: false, text: e instanceof Error ? e.message : 'Action failed' }); }
    finally { setToolBusy(false); }
  }
  const askDelete = (l: LeaderCard) => setConfirm({
    title: `Delete ${l.full_name}?`,
    description: 'This permanently deletes the leader profile. Leaders with camp history cannot be deleted (archive them instead).' + (superAdmin ? ' As Super Admin you can delete from the profile page with the history.' : ''),
    onConfirm: () => tool(`${apiBase}/${l.id}`, 'DELETE', undefined, () => `${l.full_name} deleted.`),
  });

  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const toggle = (k: 'specialties' | 'campTypes' | 'seasons', v: string) => set(k, filters[k].includes(v) ? filters[k].filter((x) => x !== v) : [...filters[k], v]);
  const activeCount = [filters.gender, filters.location, filters.occupation, filters.availability, filters.ageMin, filters.ageMax, filters.minCamps, filters.maxCamps].filter(Boolean).length + filters.specialties.length + filters.campTypes.length + filters.seasons.length + (filters.profile !== 'active' ? 1 : 0);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const seasonLabel = data?.seasons.find((s) => s.id === data.seasonId)?.label ?? '';

  return (
    <div>
      {!compact && (
        <>
          <div className="relative overflow-hidden rounded-3xl border border-border/60 bg-gradient-to-br from-primary/15 via-card/60 to-card/30 p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <h1 className="font-display text-2xl font-extrabold text-foreground sm:text-3xl">Leaders Pool</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">Permanent leader profiles. Availability shown is for the selected season only.</p>
              </div>
              {manager && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild variant="outline" className="rounded-full border-border/60 bg-card/60"><Link href="/portal/admin/leaders/overview"><Network className="mr-2 h-4 w-4" /> Camps overview</Link></Button>
                  <Button variant="outline" className="rounded-full border-border/60 bg-card/60" onClick={() => setImportOpen(true)}><FileSpreadsheet className="mr-2 h-4 w-4" /> Import Excel</Button>
                  <Button asChild className="rounded-full glow-orange"><Link href="/portal/admin/leaders/new"><UserPlus className="mr-2 h-4 w-4" /> Add leader</Link></Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="h-10 w-10 rounded-full border-border/60 bg-card/60" aria-label="More tools" disabled={toolBusy}>{toolBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}</Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuItem asChild><Link href="/portal/admin/leaders/specialties"><Tags className="mr-2 h-4 w-4" /> Specialties</Link></DropdownMenuItem>
                      <DropdownMenuItem asChild><Link href="/portal/admin/leaders/history"><History className="mr-2 h-4 w-4" /> Assignment history</Link></DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setConfirm({ title: 'Add 20 test leaders?', description: 'Adds 20 clearly-fake leaders (phones 0100000xxxx, tagged [TEST DATA]) so you can try the feature. Safe to repeat — existing ones are skipped.', onConfirm: () => tool(`${apiBase}/seed`, 'POST', undefined, (j) => `Added ${j.created} test leaders${j.skipped ? ` (${j.skipped} already existed)` : ''}.`) })}><Sparkles className="mr-2 h-4 w-4" /> Add 20 test leaders</DropdownMenuItem>
                      {superAdmin && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem className="text-rose-500 focus:text-rose-500" onClick={() => { setWipeText(''); setWipeOpen(true); }}><Trash2 className="mr-2 h-4 w-4" /> Delete ALL leaders…</DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
          </div>
          {notice && (
            <div className={cn('mt-4 flex items-center justify-between gap-3 rounded-2xl border p-3 text-sm', notice.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500' : 'border-rose-500/30 bg-rose-500/10 text-rose-400')}>
              <span>{notice.text}</span><button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-5">
            <StatCard icon={Users} label="Active leaders" value={data?.summary.totalActive ?? '–'} sublabel="permanent pool" accent="orange" />
            <StatCard icon={UserCheck} label="Available" value={data?.summary.availableForSeason ?? '–'} sublabel={seasonLabel || 'selected season'} accent="teal" />
            <StatCard icon={UserMinus} label="1 assignment" value={data?.summary.oneAssignment ?? '–'} sublabel="one slot left" accent="gold" />
            <StatCard icon={Ban} label="Fully booked" value={data?.summary.fullyBooked ?? '–'} sublabel="2 / 2 camps" accent="orange" />
            <StatCard icon={Archive} label="Inactive" value={data?.summary.inactive ?? '–'} sublabel="not assignable" accent="gold" />
          </div>
        </>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filters.q} onChange={(e) => set('q', e.target.value)} placeholder="Search name, phone or leader number…" className="rounded-full bg-background/50 pl-9" />
        </div>
        {!fixedSeasonId && data && (
          <select value={data.seasonId ?? ''} onChange={(e) => { setSeason(e.target.value); setPage(1); }} className={cn(selectCls, 'w-auto rounded-full')} aria-label="Season">
            {data.seasons.map((s) => <option key={s.id} value={s.id}>{s.label}{s.status === 'closed' ? ' (closed)' : ''}</option>)}
          </select>
        )}
        <select value={filters.sort} onChange={(e) => set('sort', e.target.value)} className={cn(selectCls, 'w-auto rounded-full')} aria-label="Sort">
          <option value="name">Name A–Z</option>
          <option value="availability">Most available</option>
          <option value="camps_desc">Most experienced</option>
          <option value="age_asc">Youngest</option>
          <option value="age_desc">Oldest</option>
          <option value="newest">Newest added</option>
        </select>
        {!compact && (
          <div className="inline-flex overflow-hidden rounded-full border border-border/60 bg-card/50" role="group" aria-label="View">
            <button type="button" aria-label="Card view" aria-pressed={view === 'grid'} onClick={() => pickView('grid')} className={cn('px-3 py-2', view === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}><LayoutGrid className="h-4 w-4" /></button>
            <button type="button" aria-label="Table view" aria-pressed={view === 'table'} onClick={() => pickView('table')} className={cn('px-3 py-2', view === 'table' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}><List className="h-4 w-4" /></button>
          </div>
        )}
        <Button variant="outline" className="rounded-full border-border/60 bg-card/50" onClick={() => setShowFilters((v) => !v)}>
          <SlidersHorizontal className="mr-2 h-4 w-4" /> Filters{activeCount ? ` (${activeCount})` : ''}
        </Button>
        {(activeCount > 0 || filters.q) && <Button variant="ghost" className="rounded-full" onClick={() => { setFilters(EMPTY); setPage(1); }}><X className="mr-1 h-4 w-4" /> Clear all</Button>}
      </div>

      {showFilters && data && (
        <div className="mt-3 space-y-4 rounded-2xl border border-border/60 bg-card/50 p-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <label className="space-y-1 text-xs text-muted-foreground">Gender
              <select className={selectCls} value={filters.gender} onChange={(e) => set('gender', e.target.value)}><option value="">Any</option><option value="female">Female</option><option value="male">Male</option></select></label>
            <label className="space-y-1 text-xs text-muted-foreground">Location
              <select className={selectCls} value={filters.location} onChange={(e) => set('location', e.target.value)}><option value="">Egypt + Abroad</option><option value="egypt">Egypt</option><option value="abroad">Abroad</option></select></label>
            <label className="space-y-1 text-xs text-muted-foreground">Studying / working
              <select className={selectCls} value={filters.occupation} onChange={(e) => set('occupation', e.target.value)}><option value="">Any</option><option value="studying">Studying</option><option value="working">Working</option><option value="both">Both</option></select></label>
            <label className="space-y-1 text-xs text-muted-foreground">Availability ({seasonLabel})
              <select className={selectCls} value={filters.availability} onChange={(e) => set('availability', e.target.value)}><option value="">Any</option><option value="available">Available 0/2</option><option value="one_left">One slot left 1/2</option><option value="full">Fully booked 2/2</option></select></label>
            <div className="space-y-1 text-xs text-muted-foreground">Age
              <div className="flex gap-1.5"><Input type="number" inputMode="numeric" placeholder="min" value={filters.ageMin} onChange={(e) => set('ageMin', e.target.value)} className="h-9 rounded-xl" /><Input type="number" inputMode="numeric" placeholder="max" value={filters.ageMax} onChange={(e) => set('ageMax', e.target.value)} className="h-9 rounded-xl" /></div></div>
            <div className="space-y-1 text-xs text-muted-foreground">Camps attended
              <div className="flex gap-1.5"><Input type="number" inputMode="numeric" placeholder="min" value={filters.minCamps} onChange={(e) => set('minCamps', e.target.value)} className="h-9 rounded-xl" /><Input type="number" inputMode="numeric" placeholder="max" value={filters.maxCamps} onChange={(e) => set('maxCamps', e.target.value)} className="h-9 rounded-xl" /></div></div>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span>Specialties</span>
              <span className="inline-flex overflow-hidden rounded-full border border-border/60 text-[11px] font-semibold">
                <button type="button" onClick={() => set('specMode', 'any')} className={cn('px-2.5 py-0.5', filters.specMode === 'any' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>Any of</button>
                <button type="button" onClick={() => set('specMode', 'all')} className={cn('px-2.5 py-0.5', filters.specMode === 'all' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>All of</button>
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {data.options.specialties.filter((s) => s.is_active || filters.specialties.includes(s.id)).map((s) => (
                <button key={s.id} type="button" onClick={() => toggle('specialties', s.id)} className={cn('rounded-full border px-2.5 py-1 text-xs font-medium transition-colors', filters.specialties.includes(s.id) ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{s.name}</button>
              ))}
            </div>
          </div>

          {data.options.campTypes.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs text-muted-foreground">Previous camp types (any of)</p>
              <div className="flex flex-wrap gap-1.5">
                {data.options.campTypes.map((t) => <button key={t} type="button" onClick={() => toggle('campTypes', t)} className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', filters.campTypes.includes(t) ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{t}</button>)}
              </div>
            </div>
          )}
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">Previous seasons (any of)</p>
            <div className="flex flex-wrap gap-1.5">
              {data.seasons.map((s) => <button key={s.id} type="button" onClick={() => toggle('seasons', s.id)} className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', filters.seasons.includes(s.id) ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{s.label}</button>)}
            </div>
          </div>
          {manager && (
            <label className="block max-w-xs space-y-1 text-xs text-muted-foreground">Profile status
              <select className={selectCls} value={filters.profile} onChange={(e) => set('profile', e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option><option value="all">All</option></select></label>
          )}
        </div>
      )}

      <div className={cn('mt-5 transition-opacity', loading && data && 'opacity-60')}>
        {error ? (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-400">{error} <button className="ml-2 underline" onClick={load}>Retry</button></div>
        ) : !data ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-44 animate-pulse rounded-2xl border border-border/60 bg-card/40" />)}</div>
        ) : data.leaders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center text-muted-foreground">
            {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : 'No leaders match these filters.'}
          </div>
        ) : (
          view === 'table' && !compact ? (
            <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card/50">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="border-b border-border/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 font-semibold">Leader</th><th className="px-3 py-3 font-semibold">Phone</th><th className="px-3 py-3 font-semibold">Location</th><th className="px-3 py-3 font-semibold">Specialties</th><th className="px-3 py-3 font-semibold">Season</th><th className="px-3 py-3 font-semibold">Camps</th>{manager && <th className="px-3 py-3 text-right font-semibold">Actions</th>}
                </tr></thead>
                <tbody>
                  {data.leaders.map((l) => (
                    <tr key={l.id} className={cn('border-b border-border/40 last:border-0 hover:bg-muted/20', l.profile_status !== 'active' && 'opacity-60')}>
                      <td className="px-4 py-2.5"><Link href={`${profileBase}/${l.id}`} className="flex items-center gap-3"><LeaderAvatar leader={l} size={36} /><div className="min-w-0"><p className="truncate font-semibold text-foreground">{l.full_name}</p><p className="text-xs text-muted-foreground">{l.leader_number} · {l.age} · {l.gender === 'female' ? 'F' : 'M'}{l.profile_status !== 'active' ? ` · ${l.profile_status}` : ''}</p></div></Link></td>
                      <td className="px-3 py-2.5 text-muted-foreground">{l.phone}</td>
                      <td className="px-3 py-2.5 text-muted-foreground">{l.location_status === 'egypt' ? 'In Egypt' : 'Abroad'}</td>
                      <td className="px-3 py-2.5"><div className="flex max-w-[220px] flex-wrap gap-1">{l.specialties.map((s) => <SpecialtyChip key={s.id} s={s} />)}</div></td>
                      <td className="px-3 py-2.5"><AvailabilityPill value={l.availability} /></td>
                      <td className="px-3 py-2.5 text-muted-foreground">{l.total_camps}</td>
                      {manager && <td className="px-3 py-2.5"><div className="flex justify-end gap-1">
                        <Button variant="outline" size="sm" className="h-8 rounded-full border-border/60" disabled={l.profile_status !== 'active' || l.availability === 'full'} onClick={() => setAssigning(l)}>Assign</Button>
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8 rounded-full" aria-label={`Edit ${l.full_name}`}><Link href={`${profileBase}/${l.id}/edit`}><Pencil className="h-4 w-4" /></Link></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-rose-500 hover:text-rose-500" aria-label={`Delete ${l.full_name}`} onClick={() => askDelete(l)}><Trash2 className="h-4 w-4" /></Button>
                      </div></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
          <div className={cn('grid gap-4 sm:grid-cols-2', !compact && 'xl:grid-cols-3')}>
            {data.leaders.map((l) => {
              const full = l.availability === 'full';
              const blocked = full || l.profile_status !== 'active' || assign?.disabledIds?.has(l.id);
              const bar = l.availability === 'available' ? 'bg-emerald-500' : l.availability === 'one_left' ? 'bg-amber-500' : 'bg-rose-500';
              return (
                <div key={l.id} className={cn('group relative flex flex-col overflow-hidden rounded-2xl border border-border/60 bg-card/50 p-4 pt-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md', l.profile_status !== 'active' && 'opacity-60')}>
                  <span className={cn('absolute inset-x-0 top-0 h-1', bar)} />
                  <Link href={`${profileBase}/${l.id}`} className="flex items-start gap-3">
                    <LeaderAvatar leader={l} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-base font-bold text-foreground">{l.full_name}</p>
                      <p className="text-xs text-muted-foreground">{l.leader_number} · {l.age} yrs · {l.gender === 'female' ? 'Female' : 'Male'}</p>
                      <p className="mt-0.5 truncate text-xs text-foreground/80">{occupationLine(l)}</p>
                      <LocationLine leader={l} />
                    </div>
                  </Link>
                  {l.specialties.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{l.specialties.map((s) => <SpecialtyChip key={s.id} s={s} />)}</div>}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <AvailabilityPill value={l.availability} />
                    <span className="text-xs text-muted-foreground">{l.total_camps} camp{l.total_camps === 1 ? '' : 's'} · {l.total_seasons} season{l.total_seasons === 1 ? '' : 's'}</span>
                  </div>
                  {l.profile_status !== 'active' && <p className="mt-2 text-xs font-semibold capitalize text-amber-500">{l.profile_status}</p>}
                  {manager && !assign && (
                    <div className="mt-3 flex gap-2 border-t border-border/40 pt-3">
                      <Button size="sm" className="flex-1 rounded-full" disabled={l.profile_status !== 'active' || l.availability === 'full'} onClick={() => setAssigning(l)}>{l.availability === 'full' ? 'Fully booked' : 'Assign to camp'}</Button>
                      <Button asChild variant="outline" size="sm" className="rounded-full border-border/60"><Link href={`${profileBase}/${l.id}/edit`}><Pencil className="h-3.5 w-3.5" /><span className="sr-only">Edit</span></Link></Button>
                      <Button variant="outline" size="sm" className="rounded-full border-rose-500/30 text-rose-500 hover:bg-rose-500/10 hover:text-rose-500" aria-label={`Delete ${l.full_name}`} onClick={() => askDelete(l)}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                  )}
                  {assign && (
                    <Button size="sm" className="mt-3 rounded-full" disabled={blocked || assign.busyId === l.id} onClick={() => assign.onAssign(l)}>
                      {assign.busyId === l.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                      {assign.disabledIds?.has(l.id) ? 'Already on this camp' : full ? 'Fully booked' : l.profile_status !== 'active' ? 'Not assignable' : assign.label}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          )
        )}
      </div>

      {data && totalPages > 1 && (
        <div className="mt-5 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">{data.total} leaders · page {page} of {totalPages}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-full border-border/60 bg-transparent" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-full border-border/60 bg-transparent" disabled={page >= totalPages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
      {manager && <AssignToCampDialog leader={assigning} seasonId={data?.seasonId} onClose={() => setAssigning(null)} onDone={(m) => { setNotice({ ok: true, text: m }); load(); }} />}
      {manager && <LeadersImportDialog open={importOpen} onOpenChange={setImportOpen} onDone={load} />}
      <Dialog open={wipeOpen} onOpenChange={setWipeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-rose-500">Delete ALL leaders?</DialogTitle>
            <DialogDescription>This permanently erases every leader profile, their photos, notes and all camp assignment history. It cannot be undone. Type <b>DELETE ALL</b> to confirm.</DialogDescription>
          </DialogHeader>
          <Input value={wipeText} onChange={(e) => setWipeText(e.target.value)} placeholder="DELETE ALL" className="rounded-xl" />
          <Button disabled={wipeText !== 'DELETE ALL' || toolBusy} className="rounded-full bg-rose-500 text-white hover:bg-rose-600" onClick={() => { setWipeOpen(false); tool(`${apiBase}/delete-all`, 'POST', { confirm: 'DELETE ALL' }, (j) => `Deleted ${j.deleted} leaders.`); }}>
            {toolBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />} Delete everything
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
