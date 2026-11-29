'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Search, Archive, RotateCcw, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';

type Spec = { id: string; name: string; description: string | null; color: string; is_active: boolean; leader_count: number };

export function SpecialtiesManager() {
  const [list, setList] = React.useState<Spec[] | null>(null);
  const [q, setQ] = React.useState('');
  const [name, setName] = React.useState('');
  const [color, setColor] = React.useState('#e8622c');
  const [desc, setDesc] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<Spec | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);

  const load = React.useCallback(async () => {
    const r = await fetch('/api/portal/leaders/specialties');
    const j = await r.json();
    if (!r.ok) { setError(j.error || 'Failed to load'); return; }
    setList(j.specialties);
  }, []);
  React.useEffect(() => { load(); }, [load]);

  async function send(url: string, method: string, body?: object) {
    setError(null);
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setError(j.error || 'Failed'); return false; }
    await load();
    return true;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy('add');
    if (await send('/api/portal/leaders/specialties', 'POST', { name, color, description: desc })) { setName(''); setDesc(''); }
    setBusy(null);
  }

  const shown = (list ?? []).filter((s) => s.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="max-w-3xl">
      <Link href="/portal/admin/leaders" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Leaders Pool</Link>
      <h1 className="mt-3 font-display text-2xl font-extrabold text-foreground sm:text-3xl">Specialties</h1>
      <p className="mt-1 text-sm text-muted-foreground">Tags you can put on leaders. Archiving hides a specialty from new use but keeps it on leaders who already have it.</p>

      <form onSubmit={add} className="mt-5 grid gap-3 rounded-2xl border border-border/60 bg-card/50 p-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <div className="space-y-1.5 sm:col-span-3 sm:grid sm:grid-cols-2 sm:gap-3 sm:space-y-0">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New specialty name" required className="rounded-xl bg-background/50" />
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description (optional)" className="rounded-xl bg-background/50" />
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">Color <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border border-input bg-transparent" /></label>
        <Button type="submit" className="rounded-full sm:col-start-3" disabled={busy === 'add'}>{busy === 'add' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}Add specialty</Button>
      </form>
      {error && <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}

      <div className="relative mt-5">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search specialties…" className="rounded-full bg-background/50 pl-9" />
      </div>

      {!list ? <div className="flex justify-center p-10"><Loader2 className="h-5 w-5 animate-spin" /></div> : shown.length === 0 ? (
        <p className="mt-5 rounded-2xl border border-dashed border-border/60 p-8 text-center text-muted-foreground">No specialties found.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border/40 rounded-2xl border border-border/60 bg-card/50">
          {shown.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {editing?.id === s.id ? (
                <>
                  <input type="color" value={editing.color} onChange={(e) => setEditing({ ...editing, color: e.target.value })} className="h-8 w-10 cursor-pointer rounded-md border border-input bg-transparent" />
                  <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="h-9 min-w-[140px] flex-1 rounded-xl" />
                  <Input value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} placeholder="Description" className="h-9 min-w-[140px] flex-1 rounded-xl" />
                  <Button size="sm" className="rounded-full" onClick={async () => { if (await send(`/api/portal/leaders/specialties/${s.id}`, 'PATCH', { name: editing.name, color: editing.color, description: editing.description ?? '' })) setEditing(null); }}><Check className="mr-1 h-4 w-4" />Save</Button>
                  <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setEditing(null)}>Cancel</Button>
                </>
              ) : (
                <>
                  <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                  <div className="min-w-0 flex-1">
                    <p className={`font-medium ${s.is_active ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{s.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{s.leader_count} leader{s.leader_count === 1 ? '' : 's'}{s.description ? ` · ${s.description}` : ''}{!s.is_active ? ' · archived' : ''}</p>
                  </div>
                  <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setEditing(s)}>Edit</Button>
                  {s.is_active
                    ? <Button size="sm" variant="ghost" className="rounded-full text-amber-500" onClick={() => setConfirm({ title: `Archive ${s.name}?`, description: 'It can no longer be added to leaders. Leaders who already have it keep it.', onConfirm: () => send(`/api/portal/leaders/specialties/${s.id}/archive`, 'POST') })}><Archive className="mr-1 h-4 w-4" />Archive</Button>
                    : <Button size="sm" variant="ghost" className="rounded-full" onClick={() => send(`/api/portal/leaders/specialties/${s.id}`, 'PATCH', { is_active: true })}><RotateCcw className="mr-1 h-4 w-4" />Restore</Button>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
