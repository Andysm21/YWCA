'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Phone, Pencil, Archive, RotateCcw, Loader2, Camera, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';
import { AssignToCampDialog } from '@/components/leaders/assign-to-camp-dialog';
import { LeaderAvatar, SpecialtyChip, AttendanceBadge, AvailabilityPill, LocationLine, occupationLine } from '@/components/leaders/leader-bits';
import { shrinkImage } from '@/lib/shrink-image';
import type { LeaderCard } from '@/lib/leaders/types';

type Hist = { id: string; attendance_type?: string | null; attendance_start?: string | null; attendance_end?: string | null; camp_label: string | null; status: string; assigned_by_name: string | null; assigned_at: string; removed_by_name: string | null; removed_at: string | null; removal_reason: string | null };

const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function LeaderProfile({ leaderId, manager, superAdmin, backHref }: { leaderId: string; manager: boolean; superAdmin?: boolean; backHref: string }) {
  const router = useRouter();
  const [data, setData] = React.useState<{ seasonId?: string | null; leader: LeaderCard; history: Hist[]; internal_notes: string | null } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);
  const [assigning, setAssigning] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const r = await fetch(`/api/portal/leaders/${leaderId}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Failed to load');
      setData(j);
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to load'); }
  }, [leaderId]);
  React.useEffect(() => { load(); }, [load]);

  async function call(url: string, method = 'POST', body?: BodyInit | object) {
    setBusy(true);
    try {
      const isForm = body instanceof FormData;
      const r = await fetch(url, { method, ...(body ? { body: isForm ? body : JSON.stringify(body), headers: isForm ? undefined : { 'Content-Type': 'application/json' } } : {}) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Action failed');
      await load(); router.refresh();
    } catch (e) { setConfirm({ title: 'Something went wrong', description: e instanceof Error ? e.message : 'Action failed', onConfirm: () => {} }); }
    finally { setBusy(false); }
  }

  async function onPhoto(file: File | null) {
    if (!file) return;
    const fd = new FormData(); fd.append('file', await shrinkImage(file, 900, 0.82));
    call(`/api/portal/leaders/${leaderId}/photo`, 'POST', fd);
  }

  async function remove(force: boolean) {
    setBusy(true);
    try {
      const r = await fetch(`/api/portal/leaders/${leaderId}${force ? '?force=1' : ''}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409 && j.hasHistory && superAdmin && !force) {
        setBusy(false);
        setConfirm({ title: 'Delete anyway?', description: 'This leader has camp assignment history. Deleting permanently erases that history too. Archive instead if you want to keep it.', onConfirm: () => remove(true) });
        return;
      }
      if (!r.ok) throw new Error(j.error || 'Delete failed');
      router.push(backHref); router.refresh();
    } catch (e) { setConfirm({ title: 'Could not delete', description: e instanceof Error ? e.message : 'Delete failed', onConfirm: () => {} }); setBusy(false); }
  }

  if (error) return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-400">{error}</div>;
  if (!data) return <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const l = data.leader;
  const Row = ({ k, v }: { k: string; v?: string | number | null }) => v ? <div><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-sm text-foreground">{v}</dd></div> : null;

  return (
    <div>
      <Link href={backHref} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Back to Leaders Pool</Link>
      <div className="mt-4 flex flex-col gap-5 rounded-2xl border border-border/60 bg-card/50 p-5 sm:flex-row sm:items-start sm:p-6">
        <div className="flex flex-col items-center gap-2">
          <LeaderAvatar leader={l} size={112} />
          {manager && (
            <div className="flex gap-1.5">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border/60 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"><Camera className="h-3 w-3" /> Photo<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0] ?? null)} /></label>
              {l.photo_url && <button type="button" aria-label="Remove photo" className="rounded-full border border-border/60 p-1.5 text-muted-foreground hover:text-rose-400" onClick={() => setConfirm({ title: 'Remove photo?', description: 'The profile photo will be deleted.', onConfirm: () => call(`/api/portal/leaders/${leaderId}/photo`, 'DELETE') })}><Trash2 className="h-3 w-3" /></button>}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold text-foreground">{l.full_name}</h1>
            <span className="rounded-full border border-border/60 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">{l.leader_number}</span>
            {l.profile_status !== 'active' && <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold capitalize text-amber-500">{l.profile_status}</span>}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{l.age} yrs · {l.gender === 'female' ? 'Female' : 'Male'}</p>
          <p className="mt-1 text-sm text-foreground/90">{occupationLine(l)}</p>
          <div className="mt-1"><LocationLine leader={l} /></div>
          <a href={`tel:${l.phone}`} className="mt-3 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary"><Phone className="h-4 w-4" /> {l.phone}</a>
          {l.specialties.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{l.specialties.map((s) => <SpecialtyChip key={s.id} s={s} />)}</div>}
          <div className="mt-3"><AvailabilityPill value={l.availability} /></div>
        </div>
        {manager && (
          <div className="flex flex-wrap gap-2 sm:flex-col">
            {l.profile_status === 'active' && <Button disabled={busy || l.availability === 'full'} className="rounded-full glow-orange" onClick={() => setAssigning(true)}>{l.availability === 'full' ? 'Fully booked' : 'Assign to camp'}</Button>}
            <Button asChild variant="outline" className="rounded-full border-border/60"><Link href={`/portal/admin/leaders/${l.id}/edit`}><Pencil className="mr-2 h-4 w-4" /> Edit</Link></Button>
            {l.profile_status === 'active'
              ? <Button variant="outline" disabled={busy} className="rounded-full border-border/60 text-amber-500" onClick={() => setConfirm({ title: `Archive ${l.full_name}?`, description: 'Archived leaders cannot receive new assignments and leave the normal directory. Existing assignments and all history are kept. You can reactivate them any time.', onConfirm: () => call(`/api/portal/leaders/${l.id}/archive`) })}><Archive className="mr-2 h-4 w-4" /> Archive</Button>
              : <Button variant="outline" disabled={busy} className="rounded-full border-border/60" onClick={() => call(`/api/portal/leaders/${l.id}/reactivate`)}><RotateCcw className="mr-2 h-4 w-4" /> Reactivate</Button>}
            <Button variant="outline" disabled={busy} className="rounded-full border-rose-500/30 text-rose-500 hover:text-rose-500" onClick={() => setConfirm({ title: `Delete ${l.full_name}?`, description: 'This permanently deletes the profile, photo and notes. It cannot be undone.', onConfirm: () => remove(false) })}><Trash2 className="mr-2 h-4 w-4" /> Delete</Button>
          </div>
        )}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-border/60 bg-card/50 p-5">
          <h2 className="font-display text-base font-bold text-foreground">Details</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <Row k="Date of birth" v={fmt(l.date_of_birth)} /><Row k="University" v={l.university} /><Row k="Faculty" v={l.faculty} /><Row k="Major" v={l.major} />
            <Row k="Employer" v={l.employer} /><Row k="Job title" v={l.job_title} />
          </dl>
          {l.additional_details && <p className="mt-3 whitespace-pre-wrap text-sm text-foreground/80">{l.additional_details}</p>}
        </div>
        <div className="rounded-2xl border border-border/60 bg-card/50 p-5">
          <h2 className="font-display text-base font-bold text-foreground">Experience</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <Row k="Total camps" v={l.total_camps} /><Row k="Seasons" v={l.total_seasons} />
            <Row k="Last assigned" v={l.last_assigned_at ? fmt(l.last_assigned_at) : '—'} /><Row k="This season" v={`${l.season_count} / 2`} />
          </dl>
          {l.camp_types.length > 0 && <p className="mt-3 text-sm text-muted-foreground">Camp types: <span className="text-foreground/90">{l.camp_types.join(', ')}</span></p>}
        </div>
      </div>

      {manager && (
        <div className="mt-5 rounded-2xl border border-border/60 bg-card/50 p-5">
          <h2 className="font-display text-base font-bold text-foreground">Internal notes</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm text-foreground/80">{data.internal_notes || 'No notes.'}</p>
        </div>
      )}

      <div className="mt-5 rounded-2xl border border-border/60 bg-card/50 p-5">
        <h2 className="font-display text-base font-bold text-foreground">{manager ? 'Assignment history' : 'Assignments at your camp'}</h2>
        {data.history.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No assignments yet.</p> : (
          <ul className="mt-3 divide-y divide-border/40">
            {data.history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div><p className="font-medium text-foreground">{h.camp_label ?? 'Deleted camp'}</p>
                  <div className="mt-1"><AttendanceBadge type={h.attendance_type} start={h.attendance_start} end={h.attendance_end} /></div>
                  <p className="text-xs text-muted-foreground">Assigned {fmt(h.assigned_at)}{h.assigned_by_name ? ` by ${h.assigned_by_name}` : ''}{h.removed_at ? ` · removed ${fmt(h.removed_at)}${h.removed_by_name ? ` by ${h.removed_by_name}` : ''}${h.removal_reason ? ` (${h.removal_reason})` : ''}` : ''}</p></div>
                <span className={h.status === 'active' ? 'rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-500' : 'rounded-full bg-zinc-500/15 px-2.5 py-0.5 text-xs font-semibold text-zinc-400'}>{h.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
      {manager && <AssignToCampDialog leader={assigning ? l : null} seasonId={data.seasonId} onClose={() => setAssigning(false)} onDone={() => { load(); router.refresh(); }} />}
    </div>
  );
}
