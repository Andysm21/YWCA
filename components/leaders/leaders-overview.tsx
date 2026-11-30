'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Phone, UserX, CalendarDays } from 'lucide-react';
import { LeaderAvatar, SpecialtyChip, AttendanceBadge } from '@/components/leaders/leader-bits';
import { cn } from '@/lib/utils';
import type { SeasonOption, SpecialtyTag } from '@/lib/leaders/types';

type L = { assignment_id: string; attendance_type?: string | null; attendance_start?: string | null; attendance_end?: string | null; id: string; full_name: string; leader_number: string; phone: string; gender: 'female' | 'male'; age: number; photo_url: string | null; specialties: SpecialtyTag[]; season_count: number };
type C = { id: string; name: string; date_start: string; date_end: string; capacity: number; required: number; assigned: number; leaders: L[]; state: 'no_target' | 'over' | 'complete' | 'needs_more' };
type Data = { seasons: SeasonOption[]; seasonId: string | null; camps: C[]; unassigned: { id: string; full_name: string; leader_number: string; specialties: SpecialtyTag[] }[]; totals: { camps: number; required: number; assigned: number } };

const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const STATE: Record<C['state'], { label: string; cls: string }> = {
  complete: { label: 'Fully staffed', cls: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-500' },
  needs_more: { label: 'Needs leaders', cls: 'border-rose-500/30 bg-rose-500/15 text-rose-500' },
  over: { label: 'Over target', cls: 'border-amber-500/30 bg-amber-500/15 text-amber-500' },
  no_target: { label: 'No target set', cls: 'border-border/60 bg-muted/40 text-muted-foreground' },
};

export function LeadersOverview() {
  const [data, setData] = React.useState<Data | null>(null);
  const [season, setSeason] = React.useState<string | undefined>();
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    setData(null);
    fetch(`/api/portal/leaders/overview${season ? `?season=${season}` : ''}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Failed'); if (alive) { setData(j); setError(null); } })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Failed to load'));
    return () => { alive = false; };
  }, [season]);

  return (
    <div>
      <Link href="/portal/admin/leaders" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to Leaders Pool</Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-foreground sm:text-3xl">Camps &amp; Leaders overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Who is leading which camp, and where leaders are still needed.</p>
        </div>
        {data && (
          <select value={data.seasonId ?? ''} onChange={(e) => setSeason(e.target.value)} className="h-9 rounded-full border border-input bg-background/50 px-3 text-sm" aria-label="Season">
            {data.seasons.map((s) => <option key={s.id} value={s.id}>{s.label}{s.status === 'closed' ? ' (closed)' : ''}</option>)}
          </select>
        )}
      </div>

      {error ? <p className="mt-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center text-sm text-rose-400">{error}</p>
        : !data ? <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        : (
          <>
            <div className="mt-5 grid grid-cols-3 gap-3">
              {[['Camps', data.totals.camps], ['Leaders assigned', data.totals.assigned], ['Leaders still required', Math.max(0, data.totals.required - data.totals.assigned)]].map(([k, v]) => (
                <div key={k as string} className="rounded-2xl border border-border/60 bg-card/50 p-4"><p className="font-display text-2xl font-extrabold text-foreground">{v}</p><p className="text-xs text-muted-foreground">{k}</p></div>
              ))}
            </div>

            {data.camps.length === 0 ? <p className="mt-6 rounded-2xl border border-dashed border-border/60 p-10 text-center text-muted-foreground">No camps in this season.</p> : (
              <div className="mt-5 grid gap-4 lg:grid-cols-2">
                {data.camps.map((c) => {
                  const pct = c.required > 0 ? Math.min(100, Math.round((c.assigned / c.required) * 100)) : c.assigned > 0 ? 100 : 0;
                  return (
                    <section key={c.id} className="rounded-2xl border border-border/60 bg-card/50 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <Link href={`/portal/admin/camps/${c.id}`} className="font-display text-lg font-bold text-foreground hover:text-primary">{c.name}</Link>
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="h-3 w-3" /> {fmt(c.date_start)} – {fmt(c.date_end)}</p>
                        </div>
                        <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', STATE[c.state].cls)}>{STATE[c.state].label}</span>
                      </div>
                      <div className="mt-3">
                        <div className="flex justify-between text-xs text-muted-foreground"><span>{c.assigned}{c.required ? ` / ${c.required}` : ''} leaders</span>{c.required > c.assigned && <span className="text-rose-400">{c.required - c.assigned} more needed</span>}</div>
                        <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted/50"><div className={cn('h-full rounded-full', c.state === 'needs_more' ? 'bg-rose-500' : c.state === 'over' ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${pct}%` }} /></div>
                      </div>
                      {c.leaders.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No leaders assigned yet.</p> : (
                        <ul className="mt-4 divide-y divide-border/40">
                          {c.leaders.map((l) => (
                            <li key={l.assignment_id} className="flex items-center gap-3 py-2.5">
                              <LeaderAvatar leader={l} size={40} />
                              <div className="min-w-0 flex-1">
                                <Link href={`/portal/admin/leaders/${l.id}`} className="block truncate text-sm font-semibold text-foreground hover:text-primary">{l.full_name}</Link>
                                <div className="mt-0.5 flex flex-wrap gap-1"><AttendanceBadge type={l.attendance_type} start={l.attendance_start} end={l.attendance_end} />{l.specialties.slice(0, 3).map((s) => <SpecialtyChip key={s.id} s={s} />)}</div>
                              </div>
                              <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"><Phone className="h-3 w-3" /> {l.phone}</a>
                              <span className="hidden text-[11px] text-muted-foreground sm:block">{l.season_count}/2</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            )}

            <section className="mt-6 rounded-2xl border border-border/60 bg-card/50 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-foreground"><UserX className="h-4 w-4 text-muted-foreground" /> Not assigned to any camp this season ({data.unassigned.length})</h2>
              {data.unassigned.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Every active leader has a camp.</p> : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {data.unassigned.map((u) => <Link key={u.id} href={`/portal/admin/leaders/${u.id}`} className="rounded-full border border-border/60 px-3 py-1 text-xs font-medium text-foreground hover:border-primary/50">{u.full_name}</Link>)}
                </div>
              )}
            </section>
          </>
        )}
    </div>
  );
}
