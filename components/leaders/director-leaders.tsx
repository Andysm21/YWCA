'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { ConfirmDialog, type ConfirmState } from '@/components/portal/confirm-dialog';
import { LeadersDirectory } from '@/components/leaders/leaders-directory';
import type { LeaderCard } from '@/lib/leaders/types';

/** Director's Leaders Pool: browse everyone, assign to THEIR camp only (the server never accepts a camp id from here). */
export function DirectorLeaders() {
  const [assigned, setAssigned] = React.useState<Set<string>>(new Set());
  const [camp, setCamp] = React.useState<{ name: string; seasonId: string; seasonLabel: string; assigned: number; required: number } | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [confirm, setConfirm] = React.useState<ConfirmState>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const loadRoster = React.useCallback(async () => {
    const r = await fetch('/api/portal/director/camp-roster');
    if (!r.ok) return;
    const j = await r.json();
    setAssigned(new Set((j.roster as any[]).filter((x) => x.status === 'active').map((x) => x.leader_id)));
    setCamp({ name: j.camp.name, seasonId: j.camp.seasonId, seasonLabel: j.camp.seasonLabel, assigned: j.assigned, required: j.required });
  }, []);
  React.useEffect(() => { loadRoster(); }, [loadRoster]);

  const onAssign = (l: LeaderCard) => {
    if (!camp) return;
    setConfirm({
      title: `Assign ${l.full_name} to ${camp.name}?`,
      description: `${l.leader_number} · ${l.age} yrs · currently ${l.season_count}/2 camps in ${camp.seasonLabel}. After this: ${l.season_count + 1}/2. Your roster: ${camp.assigned} → ${camp.assigned + 1}${camp.required ? ` of ${camp.required}` : ''}.`,
      onConfirm: async () => {
        setBusyId(l.id); setNotice(null);
        try {
          const res = await fetch('/api/portal/director/camp-roster', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leader_id: l.id }) });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error || 'Assignment failed');
          if (j.overTarget) setNotice('Your camp now has more leaders than its target. The assignment was still saved.');
        } catch (e) { setNotice(e instanceof Error ? e.message : 'Assignment failed'); }
        await loadRoster();
        setBusyId(null);
      },
    });
  };

  if (!camp) return <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return (
    <div>
      {notice && <p className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-500">{notice}</p>}
      <p className="mb-2 text-sm text-muted-foreground">Assigning to <b className="text-foreground">{camp.name}</b> · {camp.seasonLabel} · <Link href="/portal/director/roster" className="text-primary underline">view my roster</Link></p>
      <LeadersDirectory apiBase="/api/portal/director/leaders" profileBase="/portal/director/leaders" manager={false} fixedSeasonId={camp.seasonId}
        assign={{ label: 'Assign to my camp', disabledIds: assigned, busyId, onAssign }} />
      <ConfirmDialog state={confirm} onClose={() => setConfirm(null)} />
    </div>
  );
}
