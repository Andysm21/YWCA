'use client';

import * as React from 'react';
import Link from 'next/link';
import { Loader2, Users, UserCheck, ClipboardList, Clock3, Baby } from 'lucide-react';
import { StatCard } from '@/components/shared/stat-card';
import { Button } from '@/components/ui/button';
import { CampStatusPieChart, CampFillRateBar } from '@/components/portal/camp-analytics-charts';
import { formatDateRange } from '@/lib/camp-data';

type Dash = {
  camp: { name: string; seasonLabel: string; dateStart: string; dateEnd: string; capacity: number };
  leaders: { assigned: number; required: number; remaining: number; state: string };
  analytics: { capacity: number; filled: number; fillRatePct: number; statusCounts: Record<string, number>; attending: number; waitlist: number; firstTimers: number; byGrade: [string, number][]; byTshirt: [string, number][] };
};

function Breakdown({ title, items }: { title: string; items: [string, number][] }) {
  const max = Math.max(1, ...items.map(([, n]) => n));
  return (
    <div className="rounded-2xl border border-border/60 bg-card/50 p-5">
      <h3 className="font-display text-base font-bold text-foreground">{title}</h3>
      {items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No data yet.</p> : (
        <ul className="mt-4 space-y-2.5">{items.map(([label, n]) => (
          <li key={label}><div className="flex justify-between text-sm"><span className="truncate text-foreground/90">{label}</span><span className="font-semibold text-foreground">{n}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-brand-orange to-brand-ember" style={{ width: `${(n / max) * 100}%` }} /></div></li>
        ))}</ul>
      )}
    </div>
  );
}

export function DirectorDashboard() {
  const [d, setD] = React.useState<Dash | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    fetch('/api/portal/director/dashboard').then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Failed to load'); setD(j); }).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-sm text-rose-400">{error}</div>;
  if (!d) return <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const a = d.analytics;
  return (
    <div>
      <h1 className="font-display text-2xl font-extrabold text-foreground sm:text-3xl">{d.camp.name}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{d.camp.seasonLabel} · {formatDateRange(d.camp.dateStart, d.camp.dateEnd)} · Capacity {d.camp.capacity}</p>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        <StatCard icon={UserCheck} label="Leaders assigned" value={d.leaders.assigned} sublabel={d.leaders.required ? `of ${d.leaders.required} required` : 'no target set'} accent="orange" />
        <StatCard icon={ClipboardList} label="Leaders still needed" value={d.leaders.required ? d.leaders.remaining : '—'} sublabel={d.leaders.state === 'over' ? 'above target' : d.leaders.state === 'complete' ? 'complete' : ''} accent="teal" />
        <StatCard icon={Users} label="Campers attending" value={a.attending} sublabel={`${a.filled} / ${a.capacity} spots held`} accent="gold" />
        <StatCard icon={Clock3} label="Waitlist" value={a.waitlist} sublabel="waiting for a spot" accent="orange" />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild className="rounded-full glow-orange"><Link href="/portal/director/leaders">Browse Leaders Pool</Link></Button>
        <Button asChild variant="outline" className="rounded-full border-border/60 bg-card/50"><Link href="/portal/director/roster">My Camp Roster</Link></Button>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6"><h2 className="mb-2 font-display text-lg font-bold text-foreground">Registration status</h2><CampStatusPieChart statusCounts={a.statusCounts as any} /></div>
        <div className="rounded-2xl border border-border/60 bg-card/50 p-5 sm:p-6"><h2 className="mb-2 font-display text-lg font-bold text-foreground">Capacity fill</h2><p className="mb-4 text-sm text-muted-foreground">{a.filled} filled / {a.capacity} ({a.fillRatePct}%)</p><CampFillRateBar filledCount={a.filled} capacity={a.capacity} /></div>
      </div>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <Breakdown title="Attending campers by grade" items={a.byGrade} />
        <Breakdown title="T-shirt sizes (attending)" items={a.byTshirt} />
      </div>
      <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground"><Baby className="h-3.5 w-3.5" /> {a.firstTimers} first-time campers. Camper names and contact details are not shown in the Director portal.</p>
    </div>
  );
}
