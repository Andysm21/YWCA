'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ATTENDANCE_LABEL, type AttendanceType } from '@/components/leaders/leader-bits';
import { cn } from '@/lib/utils';
import type { LeaderCard, SeasonOption } from '@/lib/leaders/types';

type Camp = { id: string; name: string; date_start: string; date_end: string; required: number; assigned: number; leaders: { id: string }[] };
type Overview = { seasons: SeasonOption[]; seasonId: string | null; camps: Camp[] };

const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const selectCls = 'h-10 w-full rounded-xl border border-input bg-background/50 px-3 text-sm';

/** Assign one leader to any camp from the Leaders Pool (managers). Uses the same RPC + 2-per-season rule as the camp page. */
export function AssignToCampDialog({ leader, seasonId, onClose, onDone }: { leader: LeaderCard | null; seasonId?: string | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [season, setSeason] = React.useState<string | undefined>(seasonId ?? undefined);
  const [data, setData] = React.useState<Overview | null>(null);
  const [campId, setCampId] = React.useState('');
  const [type, setType] = React.useState<AttendanceType | ''>('');
  const [start, setStart] = React.useState('');
  const [end, setEnd] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => { if (leader) { setSeason(seasonId ?? undefined); setCampId(''); setType(''); setStart(''); setEnd(''); setError(null); } }, [leader, seasonId]);
  React.useEffect(() => {
    if (!leader) return;
    let alive = true;
    setData(null);
    fetch(`/api/portal/leaders/overview${season ? `?season=${season}` : ''}`)
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Failed to load camps'); if (alive) { setData(j); setCampId(''); } })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Failed to load camps'));
    return () => { alive = false; };
  }, [leader, season]);

  const camp = data?.camps.find((c) => c.id === campId);
  const seasonInfo = data?.seasons.find((s) => s.id === data.seasonId);
  const closed = seasonInfo?.status === 'closed';
  const cs = camp?.date_start.slice(0, 10) ?? '';
  const ce = camp?.date_end.slice(0, 10) ?? '';

  async function submit() {
    if (!leader || !camp) { setError('Choose a camp.'); return; }
    if (!type) { setError('Choose Full camp, Weekender or Partial.'); return; }
    if (type !== 'full_camp') {
      if (!start || !end) { setError('Type the start and end dates.'); return; }
      if (end < start) { setError('End date must be on or after the start date.'); return; }
      if (start < cs || end > ce) { setError(`Dates must be inside the camp dates (${fmt(camp.date_start)} – ${fmt(camp.date_end)}).`); return; }
    }
    setBusy(true); setError(null);
    try {
      const r = await fetch(`/api/portal/camps/${camp.id}/leaders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ leader_id: leader.id, attendance_type: type, start_date: type === 'full_camp' ? undefined : start, end_date: type === 'full_camp' ? undefined : end }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Assignment failed');
      onDone(`${leader.full_name} assigned to ${camp.name} (${ATTENDANCE_LABEL[type]}).`);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : 'Assignment failed'); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={Boolean(leader)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Assign {leader?.full_name} to a camp</DialogTitle>
          <DialogDescription>Currently {leader?.season_count ?? 0}/2 camps in the selected season. Pick the camp, how they attend, and the dates.</DialogDescription>
        </DialogHeader>

        {!data && !error ? <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div> : data && (
          <div className="space-y-3">
            <label className="block space-y-1 text-xs text-muted-foreground">Season
              <select className={selectCls} value={data.seasonId ?? ''} onChange={(e) => setSeason(e.target.value)}>
                {data.seasons.map((s) => <option key={s.id} value={s.id}>{s.label}{s.status === 'closed' ? ' (closed)' : ''}</option>)}
              </select></label>
            {closed ? <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">This season is closed — assignments can no longer change.</p> : (
              <label className="block space-y-1 text-xs text-muted-foreground">Camp
                <select className={selectCls} value={campId} onChange={(e) => { setCampId(e.target.value); setStart(''); setEnd(''); setError(null); }}>
                  <option value="">Choose a camp…</option>
                  {data.camps.map((c) => <option key={c.id} value={c.id} disabled={c.leaders.some((l) => l.id === leader?.id)}>{c.name} · {fmt(c.date_start)} – {fmt(c.date_end)} · {c.assigned}{c.required ? `/${c.required}` : ''} leaders{c.leaders.some((l) => l.id === leader?.id) ? ' (already on it)' : ''}</option>)}
                </select></label>
            )}
            {camp && !closed && (
              <>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Attendance type">
                  {(['full_camp', 'weekender', 'partial'] as AttendanceType[]).map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => { setType(t); setError(null); }}
                      className={cn('rounded-xl border px-2 py-3 text-sm font-semibold transition-colors', type === t ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{ATTENDANCE_LABEL[t]}</button>
                  ))}
                </div>
                {type === 'full_camp' && <p className="rounded-xl border border-border/60 bg-muted/30 p-3 text-sm text-muted-foreground">Full camp uses the camp dates: {fmt(camp.date_start)} – {fmt(camp.date_end)}.</p>}
                {(type === 'weekender' || type === 'partial') && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1 text-xs text-muted-foreground">From
                      <Input type="date" value={start} min={cs} max={ce} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} className="rounded-xl" /></label>
                    <label className="space-y-1 text-xs text-muted-foreground">To
                      <Input type="date" value={end} min={start || cs} max={ce} onChange={(e) => setEnd(e.target.value)} className="rounded-xl" /></label>
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" className="rounded-full" onClick={onClose}>Cancel</Button>
          <Button className="rounded-full" disabled={busy || !camp || !type || closed} onClick={submit}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Assign leader</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
