'use client';

import * as React from 'react';
import { Loader2, UserCog, UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';

type Dir = { id: string; director_name: string; director_email: string; status: string; created_at: string; revoked_at: string | null; revoke_reason: string | null; cleanup_pending: boolean };
const fmt = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Super Admin only: create / revoke / reassign the camp's single Camp Director. */
export function DirectorManagement({ campId, locked }: { campId: string; locked?: boolean }) {
  const [state, setState] = React.useState<{ current: Dir | null; previous: Dir[] } | null>(null);
  const [name, setName] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);

  const load = React.useCallback(async () => {
    const r = await fetch(`/api/portal/super-admin/camps/${campId}/director`);
    if (r.ok) setState(await r.json());
  }, [campId]);
  React.useEffect(() => { load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/portal/super-admin/camps/${campId}/director`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ full_name: name, username, password }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not create the Director');
      setName(''); setUsername(''); setPassword(''); setMsg({ ok: true, text: 'Camp Director created. Give them the username and password; they sign in at /portal/login.' }); await load();
    } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed' }); }
    finally { setBusy(false); }
  }

  function revoke() {
    setConfirm({
      title: `Revoke ${state?.current?.director_name}?`,
      description: 'They lose access immediately. Their past roster changes stay in the audit log. You can then invite another Director for this camp.',
      onConfirm: async () => {
        setBusy(true);
        const r = await fetch(`/api/portal/super-admin/camps/${campId}/director/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        const j = await r.json().catch(() => ({}));
        setMsg(r.ok ? { ok: true, text: 'Camp Director revoked.' } : { ok: false, text: j.error || 'Failed to revoke' });
        await load(); setBusy(false);
      },
    });
  }

  return (
    <div className="rounded-2xl border border-border/60 bg-card/50 p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold text-foreground"><UserCog className="h-5 w-5 text-primary" /> Camp Director</h2>
      {!state ? <Loader2 className="mt-3 h-4 w-4 animate-spin" /> : state.current ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{state.current.director_name}</p>
            <p className="text-sm text-muted-foreground">Username: {state.current.director_email} · since {fmt(state.current.created_at)}</p>
          </div>
          <Button variant="outline" disabled={busy || locked} className="rounded-full border-rose-500/40 text-rose-400" onClick={revoke}><UserX className="mr-2 h-4 w-4" /> Revoke / reassign</Button>
        </div>
      ) : (
        <form onSubmit={create} className="mt-3 grid gap-3 sm:grid-cols-2 sm:items-end">
          <div className="space-y-1.5"><Label>Full name</Label><Input value={name} onChange={(e) => setName(e.target.value)} required className="rounded-xl bg-background/50" /></div>
          <div className="space-y-1.5"><Label>Username</Label><Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" placeholder="e.g. kids.director" className="rounded-xl bg-background/50" /></div>
          <div className="space-y-1.5"><Label>Password (min 8)</Label><Input type="text" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" className="rounded-xl bg-background/50" /></div>
          <Button type="submit" disabled={busy || locked} className="rounded-full">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Create Camp Director</Button>
        </form>
      )}
      {msg && <p className={`mt-3 text-sm ${msg.ok ? 'text-emerald-500' : 'text-rose-400'}`}>{msg.text}</p>}
      {state && state.previous.length > 0 && (
        <div className="mt-4 border-t border-border/40 pt-3">
          <p className="text-xs font-semibold text-muted-foreground">Previous Directors</p>
          <ul className="mt-1.5 space-y-1 text-sm text-muted-foreground">
            {state.previous.map((p) => <li key={p.id}>{p.director_name} (@{p.director_email}) · {fmt(p.created_at)}{p.revoked_at ? ` → ${fmt(p.revoked_at)}` : ''}{p.revoke_reason ? ` · ${p.revoke_reason}` : ''}{p.cleanup_pending ? ' · account cleanup pending' : ''}</li>)}
          </ul>
        </div>
      )}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
