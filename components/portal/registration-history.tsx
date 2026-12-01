'use client';

import * as React from 'react';
import { History, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { HistoryItem, HistoryTone } from '@/app/api/portal/registrations/[id]/history/route';

const DOT: Record<HistoryTone, string> = {
  neutral: 'bg-muted-foreground/50',
  good: 'bg-emerald-500',
  warn: 'bg-amber-500',
  bad: 'bg-rose-500',
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Cairo' });

/** Gap since the previous entry: "3 h later", "2 d later". */
function gap(prev: string, cur: string) {
  const s = Math.max(0, (new Date(cur).getTime() - new Date(prev).getTime()) / 1000);
  if (s < 60) return null;
  if (s < 3600) return `${Math.round(s / 60)} min later`;
  if (s < 86400) return `${Math.round(s / 3600)} h later`;
  return `${Math.round(s / 86400)} d later`;
}

export function RegistrationHistory({ registrationId, refreshKey }: { registrationId: string; refreshKey?: string }) {
  const [items, setItems] = React.useState<HistoryItem[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [needsMigration, setNeedsMigration] = React.useState(false);
  const [hideMinor, setHideMinor] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    fetch(`/api/portal/registrations/${registrationId}/history`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.error) setError(j.error);
        setNeedsMigration(Boolean(j.needsMigration));
        setItems(j.items ?? []);
      })
      .catch(() => alive && setError('Could not load history.'));
    return () => { alive = false; };
  }, [registrationId, refreshKey]);

  const shown = (items ?? []).filter((i) => !(hideMinor && (i.type === 'email' || i.type === 'document' || i.type === 'position_changed')));

  return (
    <section className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2.5 font-display text-lg font-bold text-foreground">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><History className="h-4 w-4" /></span>
          History
        </h2>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={hideMinor} onChange={(e) => setHideMinor(e.target.checked)} /> Hide emails, uploads and position shuffles
        </label>
      </div>

      {items === null && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {needsMigration && (
        <p className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground">
          History is not switched on yet: the database update (<span className="font-mono">20260903000001_registration_events.sql</span>) has not been run.
        </p>
      )}
      {items && !needsMigration && shown.length === 0 && !error && <p className="text-sm text-muted-foreground">No history recorded.</p>}

      {shown.length > 0 && (
        <ol className="relative ml-1.5 border-l border-border/60">
          {shown.map((i, idx) => {
            const g = idx > 0 ? gap(shown[idx - 1].at, i.at) : null;
            return (
              <li key={i.id} className="relative pb-5 pl-6 last:pb-0">
                <span className={cn('absolute -left-[5px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-background', DOT[i.tone])} />
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <p className="text-sm font-semibold text-foreground">{i.title}</p>
                  {i.approximate && <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">time approximate</span>}
                </div>
                <p className="text-xs text-muted-foreground">
                  {fmt(i.at)}{i.actor ? ` · by ${i.actor}` : ''}{g ? ` · ${g}` : ''}
                </p>
                {i.detail && <p className="mt-0.5 text-sm text-muted-foreground">{i.detail}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
