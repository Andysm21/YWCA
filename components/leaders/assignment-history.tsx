'use client';

import * as React from 'react';
import Link from 'next/link';
import { AttendanceBadge } from '@/components/leaders/leader-bits';
import { ArrowLeft, Loader2 } from 'lucide-react';

type Row = { id: string; attendance_type?: string | null; attendance_start?: string | null; attendance_end?: string | null; leader_id: string; camp_label: string | null; status: string; assigned_by_name: string | null; assigned_at: string; removed_by_name: string | null; removed_at: string | null; removal_reason: string | null; leaders: { full_name: string; leader_number: string } | { full_name: string; leader_number: string }[] | null };
const fmt = (d: string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function AssignmentHistory() {
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [status, setStatus] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setRows(null);
    fetch(`/api/portal/leaders/history${status ? `?status=${status}` : ''}`).then(async (r) => {
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Failed to load');
      setRows(j.history);
    }).catch((e) => setError(e.message));
  }, [status]);

  return (
    <div>
      <Link href="/portal/admin/leaders" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Leaders Pool</Link>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-extrabold text-foreground sm:text-3xl">Assignment history</h1>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-full border border-input bg-background/50 px-3 text-sm" aria-label="Status"><option value="">All</option><option value="active">Active</option><option value="removed">Removed</option></select>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Most recent 500 assignments across all camps and seasons. Nothing here is ever deleted.</p>
      {error ? <p className="mt-4 text-sm text-rose-400">{error}</p> : !rows ? <div className="flex justify-center p-12"><Loader2 className="h-5 w-5 animate-spin" /></div> : rows.length === 0 ? (
        <p className="mt-5 rounded-2xl border border-dashed border-border/60 p-10 text-center text-muted-foreground">No assignments yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-border/60 bg-card/50">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-border/60 text-left text-muted-foreground">{['Leader', 'Camp', 'Status', 'Assigned', 'Removed'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const l = Array.isArray(r.leaders) ? r.leaders[0] : r.leaders;
                return (
                  <tr key={r.id} className="border-b border-border/40 last:border-0">
                    <td className="px-4 py-3"><Link href={`/portal/admin/leaders/${r.leader_id}`} className="font-medium text-foreground hover:text-primary">{l?.full_name ?? '—'}</Link><p className="text-xs text-muted-foreground">{l?.leader_number}</p></td>
                    <td className="px-4 py-3 text-foreground/90">{r.camp_label ?? 'Deleted camp'}<div className="mt-1"><AttendanceBadge type={r.attendance_type} start={r.attendance_start} end={r.attendance_end} /></div></td>
                    <td className="px-4 py-3"><span className={r.status === 'active' ? 'rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-500' : 'rounded-full bg-zinc-500/15 px-2.5 py-0.5 text-xs font-semibold text-zinc-400'}>{r.status}</span></td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{fmt(r.assigned_at)}<br />{r.assigned_by_name ?? ''}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{r.removed_at ? <>{fmt(r.removed_at)}<br />{r.removed_by_name ?? ''}{r.removal_reason ? ` · ${r.removal_reason}` : ''}</> : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
