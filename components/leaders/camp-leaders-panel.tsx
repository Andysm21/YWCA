'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2, UserPlus, Trash2, Phone, AlertTriangle, CheckCircle2, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';
import { LeadersDirectory } from '@/components/leaders/leaders-directory';
import { LeaderAvatar, SpecialtyChip, AttendanceBadge, ATTENDANCE_LABEL, type AttendanceType } from '@/components/leaders/leader-bits';
import { DirectorManagement } from '@/components/leaders/director-management';
import { cn } from '@/lib/utils';
import type { LeaderCard } from '@/lib/leaders/types';

type RosterRow = { id: string; leader_id: string; status: string; attendance_type?: string | null; attendance_start?: string | null; attendance_end?: string | null; assigned_by_name: string | null; assigned_at: string; removed_at: string | null; removed_by_name: string | null; removal_reason: string | null; leader: LeaderCard | null };
type RosterData = {
  camp: { id: string; name: string; seasonId: string; seasonLabel: string; seasonStatus: string; requiredLeaders: number; dateStart: string; dateEnd: string };
  roster: RosterRow[]; assigned: number; required: number; remaining: number; state: 'no_target' | 'needs_more' | 'complete' | 'over';
};

const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Leaders tab of a camp. Used by managers (camp page, any camp) and by a Camp Director (their own camp).
 * `endpoints` decides which API family is called, so the same UI never reaches another camp's data.
 */
export function CampLeadersPanel({
  rosterUrl, removeBase, directoryUrl, profileBase, canEditRequirement, requirementUrl, campIdForDirectorMgmt,
}: {
  rosterUrl: string;
  /** removal posts to `${removeBase}/${assignmentId}/remove` (a string, because functions can't cross the server->client boundary) */
  removeBase: string;
  directoryUrl: string;
  profileBase: string;
  canEditRequirement?: boolean;
  requirementUrl?: string;
  /** Super Admin only: show Camp Director management */
  campIdForDirectorMgmt?: string;
}) {
  const [data, setData] = React.useState<RosterData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState<RosterRow | null>(null);
  const [reason, setReason] = React.useState('');
  const [editReq, setEditReq] = React.useState(false);
  const [reqValue, setReqValue] = React.useState('');

  const load = React.useCallback(async () => {
    try {
      const r = await fetch(rosterUrl);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Failed to load roster');
      setData(j); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load roster'); }
  }, [rosterUrl]);
  React.useEffect(() => { load(); }, [load]);

  const assignedIds = React.useMemo(() => new Set((data?.roster ?? []).filter((r) => r.status === 'active').map((r) => r.leader_id)), [data]);
  const closed = data?.camp.seasonStatus === 'closed';

  const [picking, setPicking] = React.useState<LeaderCard | null>(null);
  const [attType, setAttType] = React.useState<AttendanceType | ''>('');
  const [attStart, setAttStart] = React.useState('');
  const [attEnd, setAttEnd] = React.useState('');
  const [pickError, setPickError] = React.useState<string | null>(null);

  function askAssign(l: LeaderCard) {
    setPicking(l); setAttType(''); setAttStart(''); setAttEnd(''); setPickError(null);
  }

  async function submitAssign() {
    if (!data || !picking) return;
    if (!attType) { setPickError('Choose Full camp, Weekender or Partial.'); return; }
    const camp = data.camp;
    const start = attType === 'full_camp' ? camp.dateStart : attStart;
    const end = attType === 'full_camp' ? camp.dateEnd : attEnd;
    if (attType !== 'full_camp') {
      if (!start || !end) { setPickError('Type the start and end dates.'); return; }
      if (end < start) { setPickError('End date must be on or after the start date.'); return; }
      if (start < camp.dateStart.slice(0, 10) || end > camp.dateEnd.slice(0, 10)) { setPickError(`Dates must be inside the camp dates (${fmt(camp.dateStart)} – ${fmt(camp.dateEnd)}).`); return; }
    }
    const l = picking;
    setPickError(null); setBusyId(l.id); setNotice(null);
    try {
      const res = await fetch(rosterUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leader_id: l.id, attendance_type: attType, start_date: attType === 'full_camp' ? undefined : start, end_date: attType === 'full_camp' ? undefined : end }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'Assignment failed');
      if (j.overTarget) setNotice('Heads up: this camp now has more leaders than its target. The assignment was still saved.');
      setPicking(null);
      await load();
    } catch (e) { setPickError(e instanceof Error ? e.message : 'Assignment failed'); await load(); }
    finally { setBusyId(null); }
  }

  async function doRemove() {
    if (!removing) return;
    const row = removing;
    setBusyId(row.id);
    try {
      const res = await fetch(`${removeBase}/${row.id}/remove`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Removal failed');
      setRemoving(null); setReason(''); await load();
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Removal failed'); setRemoving(null); }
    finally { setBusyId(null); }
  }

  async function saveReq() {
    if (!requirementUrl) return;
    const res = await fetch(requirementUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ required_leaders: Number(reqValue) }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setNotice(j.error || 'Could not save'); return; }
    setEditReq(false); await load();
  }

  if (error) return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-400">{error} <button className="underline" onClick={load}>Retry</button></div>;
  if (!data) return <div className="flex justify-center p-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;

  const pct = data.required > 0 ? Math.min(100, Math.round((data.assigned / data.required) * 100)) : 0;
  const active = data.roster.filter((r) => r.status === 'active');

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border/60 bg-card/50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">Camp leaders</h2>
            <p className="text-sm text-muted-foreground">{data.camp.name} · {data.camp.seasonLabel}</p>
          </div>
          {!closed && <Button className="rounded-full glow-orange" onClick={() => setAdding(true)}><UserPlus className="mr-2 h-4 w-4" /> Add leaders</Button>}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <p className="font-display text-3xl font-extrabold text-foreground">{data.assigned}<span className="text-lg text-muted-foreground"> / {data.required || '—'}</span></p>
          <div className="text-sm">
            {data.state === 'complete' && <span className="inline-flex items-center gap-1 font-semibold text-emerald-500"><CheckCircle2 className="h-4 w-4" /> Complete</span>}
            {data.state === 'over' && <span className="inline-flex items-center gap-1 font-semibold text-amber-500"><AlertTriangle className="h-4 w-4" /> {data.assigned - data.required} above target</span>}
            {data.state === 'needs_more' && <span className="font-semibold text-sky-500">{data.remaining} more needed</span>}
            {data.state === 'no_target' && <span className="text-muted-foreground">No target set</span>}
          </div>
          {canEditRequirement && (editReq ? (
            <div className="flex items-center gap-2">
              <Input type="number" min={0} value={reqValue} onChange={(e) => setReqValue(e.target.value)} className="h-9 w-24 rounded-xl" aria-label="Required leaders" />
              <Button size="sm" className="rounded-full" onClick={saveReq}>Save</Button>
              <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setEditReq(false)}>Cancel</Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="rounded-full border-border/60" onClick={() => { setReqValue(String(data.required)); setEditReq(true); }}><Pencil className="mr-1.5 h-3.5 w-3.5" /> Set target</Button>
          ))}
        </div>
        {data.required > 0 && <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', data.state === 'over' ? 'bg-amber-500' : data.state === 'complete' ? 'bg-emerald-500' : 'bg-gradient-to-r from-brand-orange to-brand-ember')} style={{ width: `${pct}%` }} /></div>}
        {closed && <p className="mt-3 text-sm text-muted-foreground">This season is closed — the roster is read-only.</p>}
        {notice && <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">{notice}</p>}
      </div>

      {active.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border/60 p-10 text-center text-muted-foreground">No leaders assigned to this camp yet.</div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {active.map((r) => r.leader && (
            <li key={r.id} className="flex items-start gap-3 rounded-2xl border border-border/60 bg-card/50 p-4">
              <LeaderAvatar leader={r.leader} />
              <div className="min-w-0 flex-1">
                <Link href={`${profileBase}/${r.leader.id}`} className="block truncate font-semibold text-foreground hover:text-primary">{r.leader.full_name}</Link>
                <p className="text-xs text-muted-foreground">{r.leader.age} yrs · {r.leader.leader_number}</p>
                <a href={`tel:${r.leader.phone}`} className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-primary"><Phone className="h-3 w-3" /> {r.leader.phone}</a>
                {r.leader.specialties.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{r.leader.specialties.map((s) => <SpecialtyChip key={s.id} s={s} />)}</div>}
                <div className="mt-2"><AttendanceBadge type={r.attendance_type} start={r.attendance_start} end={r.attendance_end} /></div>
                <p className="mt-2 text-[11px] text-muted-foreground">Assigned {fmt(r.assigned_at)}{r.assigned_by_name ? ` by ${r.assigned_by_name}` : ''} · {r.leader.season_count}/2 this season</p>
              </div>
              {!closed && <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0 rounded-full text-muted-foreground hover:text-rose-400" aria-label={`Remove ${r.leader.full_name}`} disabled={busyId === r.id} onClick={() => { setReason(''); setRemoving(r); }}><Trash2 className="h-4 w-4" /></Button>}
            </li>
          ))}
        </ul>
      )}

      {campIdForDirectorMgmt && <DirectorManagement campId={campIdForDirectorMgmt} locked={closed} />}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[92dvh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add leaders to {data.camp.name}</DialogTitle>
            <DialogDescription>Availability is for {data.camp.seasonLabel}. Fully booked leaders (2/2) stay visible but can&apos;t be assigned.</DialogDescription>
          </DialogHeader>
          <LeadersDirectory apiBase={directoryUrl} profileBase={profileBase} manager={false} compact fixedSeasonId={data.camp.seasonId}
            assign={{ label: 'Assign to this camp', disabledIds: assignedIds, busyId, onAssign: askAssign }} />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(removing)} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.leader?.full_name}?</DialogTitle>
            <DialogDescription>Their slot is released immediately. The assignment stays in history.</DialogDescription>
          </DialogHeader>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" rows={3} className="rounded-xl" />
          <DialogFooter>
            <Button variant="ghost" className="rounded-full" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button className="rounded-full bg-rose-500 text-white hover:bg-rose-600" disabled={busyId === removing?.id} onClick={doRemove}>Remove from camp</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(picking)} onOpenChange={(o) => !o && setPicking(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign {picking?.full_name} to {data.camp.name}</DialogTitle>
            <DialogDescription>
              {picking ? `${picking.leader_number} · currently ${picking.season_count}/2 camps in ${data.camp.seasonLabel}. After this: ${picking.season_count + 1}/2.` : ''}
              {' '}How will they attend? Camp runs {fmt(data.camp.dateStart)} – {fmt(data.camp.dateEnd)}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Attendance type">
            {(['full_camp', 'weekender', 'partial'] as AttendanceType[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={attType === t} onClick={() => { setAttType(t); setPickError(null); }}
                className={cn('rounded-xl border px-2 py-3 text-sm font-semibold transition-colors', attType === t ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>
                {ATTENDANCE_LABEL[t]}
              </button>
            ))}
          </div>
          {attType === 'full_camp' && <p className="rounded-xl border border-border/60 bg-muted/30 p-3 text-sm text-muted-foreground">Full camp uses the camp dates: {fmt(data.camp.dateStart)} – {fmt(data.camp.dateEnd)}.</p>}
          {(attType === 'weekender' || attType === 'partial') && (
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-muted-foreground">From
                <Input type="date" value={attStart} min={data.camp.dateStart.slice(0, 10)} max={data.camp.dateEnd.slice(0, 10)} onChange={(e) => { setAttStart(e.target.value); if (!attEnd || attEnd < e.target.value) setAttEnd(e.target.value); }} className="rounded-xl" /></label>
              <label className="space-y-1 text-xs text-muted-foreground">To
                <Input type="date" value={attEnd} min={attStart || data.camp.dateStart.slice(0, 10)} max={data.camp.dateEnd.slice(0, 10)} onChange={(e) => setAttEnd(e.target.value)} className="rounded-xl" /></label>
            </div>
          )}
          {pickError && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{pickError}</p>}
          <DialogFooter>
            <Button variant="ghost" className="rounded-full" onClick={() => setPicking(null)}>Cancel</Button>
            <Button className="rounded-full" disabled={!attType || (picking ? busyId === picking.id : false)} onClick={submitAssign}>
              {picking && busyId === picking.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Assign leader
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
