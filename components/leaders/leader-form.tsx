'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Check, Camera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { LeaderAvatar } from '@/components/leaders/leader-bits';
import { shrinkImage } from '@/lib/shrink-image';
import { cn } from '@/lib/utils';
import type { LeaderCard } from '@/lib/leaders/types';

type Spec = { id: string; name: string; color: string; is_active: boolean };
const selectCls = 'h-10 w-full rounded-xl border border-input bg-background/50 px-3 text-sm';

function Field({ label, value, onChange, type = 'text', required, placeholder }: { label: string; value: string; onChange: (v: string) => void; type?: string; required?: boolean; placeholder?: string }) {
  return (
    <div className="space-y-1.5"><Label>{label}{required && <span className="text-rose-400"> *</span>}</Label>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="rounded-xl bg-background/50" /></div>
  );
}

export function LeaderForm({ leader, notes }: { leader?: LeaderCard; notes?: string }) {
  const router = useRouter();
  const editing = Boolean(leader);
  const [f, setF] = React.useState({
    full_name: leader?.full_name ?? '', phone: leader?.phone ?? '', gender: leader?.gender ?? '', date_of_birth: leader?.date_of_birth ?? '',
    country: leader?.country ?? 'Egypt', city: leader?.city ?? '', location_status: leader?.location_status ?? 'egypt',
    current_status: leader?.current_status ?? '', university: leader?.university ?? '', faculty: leader?.faculty ?? '', major: leader?.major ?? '',
    employer: leader?.employer ?? '', job_title: leader?.job_title ?? '', additional_details: leader?.additional_details ?? '', internal_notes: notes ?? '',
  });
  const [specs, setSpecs] = React.useState<Spec[]>([]);
  const [chosen, setChosen] = React.useState<string[]>(leader?.specialties.map((s) => s.id) ?? []);
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [dupes, setDupes] = React.useState<{ id: string; leader_number: string; full_name: string }[] | null>(null);

  React.useEffect(() => { fetch('/api/portal/leaders/specialties').then((r) => r.json()).then((j) => setSpecs(j.specialties ?? [])).catch(() => {}); }, []);
  React.useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const studies = f.current_status === 'studying' || f.current_status === 'both';
  const works = f.current_status === 'working' || f.current_status === 'both';
  const age = f.date_of_birth ? Math.floor((Date.now() - new Date(f.date_of_birth).getTime()) / (365.25 * 24 * 3600 * 1000)) : null;

  async function onPhoto(file: File | null) {
    if (!file) return;
    try {
      const small = await shrinkImage(file, 900, 0.82);
      setPhoto(small);
      setPreview(URL.createObjectURL(small));
    } catch { setError('Could not read that image.'); }
  }

  async function save(confirmDuplicate = false) {
    setError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { ...f, current_status: f.current_status || null, specialty_ids: chosen, confirm_duplicate: confirmDuplicate };
      const res = await fetch(editing ? `/api/portal/leaders/${leader!.id}` : '/api/portal/leaders', {
        method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (res.status === 409 && j.duplicate) { setDupes(j.matches); return; }
      if (!res.ok) throw new Error(j.error || 'Could not save');
      const id = editing ? leader!.id : j.leader.id;
      if (photo) {
        const fd = new FormData(); fd.append('file', photo);
        const up = await fetch(`/api/portal/leaders/${id}/photo`, { method: 'POST', body: fd });
        if (!up.ok) { const uj = await up.json().catch(() => ({})); throw new Error(`Saved, but the photo failed: ${uj.error || up.status}`); }
      }
      router.push(`/portal/admin/leaders/${id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(false); }} className="space-y-6">
      <section className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
        <h2 className="font-display text-lg font-bold text-foreground">Personal information</h2>
        <div className="mt-4 flex flex-col gap-5 sm:flex-row">
          <div className="flex flex-col items-center gap-2">
            {preview ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={preview} alt="" className="h-24 w-24 rounded-full object-cover ring-2 ring-border/60" /> : <LeaderAvatar leader={{ full_name: f.full_name || '?', photo_url: leader?.photo_url ?? null }} size={96} />}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/60 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
              <Camera className="h-3.5 w-3.5" /> {leader?.photo_url || preview ? 'Change photo' : 'Add photo'}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => onPhoto(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <div className="grid flex-1 gap-4 sm:grid-cols-2">
            <Field label="Full name" value={f.full_name} onChange={(v) => set('full_name', v)} required />
            <Field label="Phone number" value={f.phone} onChange={(v) => set('phone', v)} required placeholder="01xxxxxxxxx or +country…" />
            <div className="space-y-1.5"><Label>Gender <span className="text-rose-400">*</span></Label>
              <select className={selectCls} value={f.gender} onChange={(e) => set('gender', e.target.value)} required><option value="">Select…</option><option value="female">Female</option><option value="male">Male</option></select></div>
            <div className="space-y-1.5"><Label>Date of birth <span className="text-rose-400">*</span></Label>
              <Input type="date" value={f.date_of_birth} onChange={(e) => set('date_of_birth', e.target.value)} required className="rounded-xl bg-background/50" />
              {age !== null && age >= 0 && <p className="text-xs text-muted-foreground">Age: {age} (calculated)</p>}</div>
            <div className="space-y-1.5"><Label>Lives in <span className="text-rose-400">*</span></Label>
              <select className={selectCls} value={f.location_status} onChange={(e) => { set('location_status', e.target.value); if (e.target.value === 'egypt') set('country', 'Egypt'); }}><option value="egypt">Egypt</option><option value="abroad">Abroad</option></select></div>
            <Field label="Country" value={f.country} onChange={(v) => set('country', v)} required />
            <Field label="City" value={f.city} onChange={(v) => set('city', v)} />
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
        <h2 className="font-display text-lg font-bold text-foreground">Education &amp; work</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>Current status</Label>
            <select className={selectCls} value={f.current_status} onChange={(e) => set('current_status', e.target.value)}><option value="">Not set</option><option value="studying">Studying</option><option value="working">Working</option><option value="both">Both</option></select></div>
          <span className="hidden sm:block" />
          {studies && <><Field label="University" value={f.university} onChange={(v) => set('university', v)} /><Field label="Faculty" value={f.faculty} onChange={(v) => set('faculty', v)} /><Field label="Major / specialization" value={f.major} onChange={(v) => set('major', v)} /></>}
          {works && <><Field label="Employer" value={f.employer} onChange={(v) => set('employer', v)} /><Field label="Job title" value={f.job_title} onChange={(v) => set('job_title', v)} /></>}
          <div className="space-y-1.5 sm:col-span-2"><Label>Additional information</Label>
            <Textarea value={f.additional_details} onChange={(e) => set('additional_details', e.target.value)} rows={3} className="rounded-xl bg-background/50" /></div>
        </div>
      </section>

      <section className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
        <h2 className="font-display text-lg font-bold text-foreground">Specialties</h2>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {specs.filter((s) => s.is_active || chosen.includes(s.id)).map((s) => {
            const on = chosen.includes(s.id);
            return <button key={s.id} type="button" onClick={() => setChosen(on ? chosen.filter((x) => x !== s.id) : [...chosen, s.id])}
              className={cn('rounded-full border px-3 py-1.5 text-sm font-medium transition-colors', on ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground')}>{s.name}{!s.is_active && ' (archived)'}</button>;
          })}
          {specs.length === 0 && <p className="text-sm text-muted-foreground">No specialties yet — add some under Leaders → Specialties.</p>}
        </div>
      </section>

      <section className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
        <h2 className="font-display text-lg font-bold text-foreground">Internal notes</h2>
        <p className="text-xs text-muted-foreground">Only Super Admins and authorized Admins can see these. Camp Directors cannot.</p>
        <Textarea value={f.internal_notes} onChange={(e) => set('internal_notes', e.target.value)} rows={3} className="mt-3 rounded-xl bg-background/50" />
      </section>

      {dupes && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold text-amber-500">This phone number is already used by:</p>
          <ul className="mt-1 list-disc pl-5 text-foreground/90">{dupes.map((d) => <li key={d.id}>{d.full_name} ({d.leader_number})</li>)}</ul>
          <p className="mt-2 text-muted-foreground">Family members may share a number. Save anyway?</p>
          <div className="mt-3 flex gap-2"><Button type="button" size="sm" className="rounded-full" onClick={() => { setDupes(null); save(true); }}>Yes, save anyway</Button><Button type="button" size="sm" variant="ghost" className="rounded-full" onClick={() => setDupes(null)}>Cancel</Button></div>
        </div>
      )}
      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="rounded-full glow-orange" disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />}{editing ? 'Save changes' : 'Create leader'}</Button>
        <Button type="button" variant="ghost" className="rounded-full" onClick={() => router.back()}>Cancel</Button>
      </div>
    </form>
  );
}
