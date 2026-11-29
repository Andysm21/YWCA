'use client';

import * as React from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';

type A = { id: string; full_name: string; email: string; status: string; has_access: boolean; granted_by: string | null; granted_at: string | null; revoked_at: string | null };
const fmt = (d: string | null) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

/** Settings → Feature Access → Leaders Pool (Super Admin only). */
export function LeaderPoolFeatureAccess() {
  const [admins, setAdmins] = React.useState<A[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);

  const load = React.useCallback(async () => {
    const r = await fetch('/api/portal/super-admin/leader-pool-permissions');
    const j = await r.json();
    if (!r.ok) { setError(j.error || 'Failed to load'); return; }
    setAdmins(j.admins);
  }, []);
  React.useEffect(() => { load(); }, [load]);

  async function set(a: A, grant: boolean) {
    setBusy(a.id); setError(null);
    const r = await fetch('/api/portal/super-admin/leader-pool-permissions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: a.id, grant }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) setError(j.error || 'Failed');
    await load(); setBusy(null);
  }

  return (
    <div className="mt-8 rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold text-foreground"><ShieldCheck className="h-5 w-5 text-primary" /> Feature Access · Leaders Pool</h2>
      <p className="mt-1 text-sm text-muted-foreground">Super Admins always have access. An Admin can use the Leaders Pool only while access is granted here; revoking applies on their very next click.</p>
      {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}
      {!admins ? <Loader2 className="mt-4 h-4 w-4 animate-spin" /> : admins.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">No Admin accounts yet.</p> : (
        <ul className="mt-4 divide-y divide-border/40">
          {admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{a.full_name}</p>
                <p className="truncate text-xs text-muted-foreground">{a.email}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{a.has_access ? `Granted ${fmt(a.granted_at)}${a.granted_by ? ` by ${a.granted_by}` : ''}` : a.revoked_at ? `Revoked ${fmt(a.revoked_at)}` : 'Never granted'}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className={a.has_access ? 'rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-500' : 'rounded-full bg-zinc-500/15 px-2.5 py-0.5 text-xs font-semibold text-zinc-400'}>{a.has_access ? 'Has access' : 'No access'}</span>
                {a.has_access
                  ? <Button size="sm" variant="outline" disabled={busy === a.id} className="rounded-full border-rose-500/40 text-rose-400" onClick={() => setConfirm({ title: `Revoke access for ${a.full_name}?`, description: 'They will lose the Leaders Pool immediately.', onConfirm: () => set(a, false) })}>Revoke</Button>
                  : <Button size="sm" disabled={busy === a.id} className="rounded-full" onClick={() => set(a, true)}>Grant access</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
