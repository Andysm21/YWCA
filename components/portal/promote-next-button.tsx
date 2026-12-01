'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Result = { promoted: { id: string; name: string; position: number | null; emailSent: boolean }[]; remainingWaitlist: number; emailFailures: number; stoppedBy: 'capacity' | 'list' | null };

/** "Promote next N" for a camp's waiting list: strictly first-in-line, limited to the free spots. */
export function PromoteNextButton({ campId, waitlistSize, spotsFree }: { campId: string; waitlistSize: number; spotsFree: number }) {
  const router = useRouter();
  const max = Math.max(0, Math.min(waitlistSize, spotsFree));
  const [open, setOpen] = React.useState(false);
  const [n, setN] = React.useState<string>(String(Math.max(1, max)));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<Result | null>(null);

  if (waitlistSize <= 0) return null;
  const count = Math.floor(Number(n));
  const valid = Number.isFinite(count) && count >= 1 && count <= max;

  function show() { setN(String(Math.max(1, max))); setError(null); setResult(null); setOpen(true); }

  async function run() {
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/portal/camps/${campId}/promote-next`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setError(j.error ?? 'Could not promote.'); return; }
      setResult(j);
      router.refresh();
    } catch { setError('Network error. Nothing may have changed, refresh to check.'); } finally { setBusy(false); }
  }

  return (
    <>
      <Button type="button" onClick={show} className="rounded-full bg-amber-500 text-black hover:bg-amber-400">
        <ArrowUpCircle className="mr-2 h-4 w-4" /> Promote next N
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Promote from the waiting list</DialogTitle>
            <DialogDescription>
              Takes the first people in line (by waiting list position) and emails each their payment link. They hold a spot while they pay.
            </DialogDescription>
          </DialogHeader>

          {!result ? (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground"><b className="text-foreground">{waitlistSize}</b> waiting · <b className="text-foreground">{spotsFree}</b> free spot{spotsFree === 1 ? '' : 's'}</p>
              {max === 0 ? (
                <p className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/10 p-3">No free spots. Add spots to the camp first, then promote.</p>
              ) : (
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">How many to promote (max {max})</span>
                  <Input type="number" min={1} max={max} value={n} onChange={(e) => setN(e.target.value)} className="w-32" />
                </label>
              )}
              {error && <p className="text-destructive">{error}</p>}
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-foreground">Promoted {result.promoted.length}. {result.remainingWaitlist} still waiting.</p>
              <ul className="max-h-48 list-disc space-y-0.5 overflow-auto pl-5 text-muted-foreground">
                {result.promoted.map((p) => <li key={p.id}>{p.name}{p.position ? ` (was #${p.position})` : ''}{p.emailSent ? '' : ' · email failed, resend from their page'}</li>)}
              </ul>
              {result.stoppedBy === 'capacity' && <p className="text-muted-foreground">Stopped at the free spots. Add more spots to promote more.</p>}
              {result.stoppedBy === 'list' && <p className="text-muted-foreground">Waiting list ran out.</p>}
            </div>
          )}

          <DialogFooter>
            {result ? (
              <Button type="button" onClick={() => setOpen(false)}>Done</Button>
            ) : (
              <>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="button" disabled={busy || !valid || max === 0} onClick={run}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Promote {valid ? count : ''}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
