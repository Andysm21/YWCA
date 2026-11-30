'use client';

import * as React from 'react';
import { Loader2, Download, FileSpreadsheet, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type Report = { created: number; duplicates: number; blank: number; errors: { row: number; name: string; error: string }[]; warnings: { row: number; name: string; warning: string }[] };

export function LeadersImportDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [file, setFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [report, setReport] = React.useState<Report | null>(null);

  React.useEffect(() => { if (!open) { setFile(null); setError(null); setReport(null); } }, [open]);

  async function upload() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch('/api/portal/leaders/import', { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Import failed');
      setReport(j); onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'Import failed'); }
    finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-primary" /> Import leaders from Excel</DialogTitle>
          <DialogDescription>Download the template, fill one leader per row, then upload it. Existing phone numbers are skipped.</DialogDescription>
        </DialogHeader>

        {!report ? (
          <div className="space-y-4">
            <Button asChild variant="outline" className="w-full rounded-full"><a href="/api/portal/leaders/import"><Download className="mr-2 h-4 w-4" /> Download Excel template</a></Button>
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground transition-colors hover:border-primary/50">
              <FileSpreadsheet className="h-7 w-7" />
              {file ? <span className="font-semibold text-foreground">{file.name}</span> : 'Click to choose an .xlsx file (max 500 rows)'}
              <input type="file" accept=".xlsx" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-400">{error}</p>}
            <Button className="w-full rounded-full" disabled={!file || busy} onClick={upload}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null} Import leaders
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3"><p className="font-display text-2xl font-extrabold text-emerald-500">{report.created}</p><p className="text-xs text-muted-foreground">Added</p></div>
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3"><p className="font-display text-2xl font-extrabold text-amber-500">{report.duplicates}</p><p className="text-xs text-muted-foreground">Duplicates skipped</p></div>
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3"><p className="font-display text-2xl font-extrabold text-rose-500">{report.errors.length}</p><p className="text-xs text-muted-foreground">Rows with errors</p></div>
            </div>
            {report.errors.length > 0 && (
              <div className="max-h-40 space-y-1 overflow-auto rounded-xl border border-border/60 p-3 text-xs">
                {report.errors.map((e, i) => <p key={i} className="flex gap-1.5 text-rose-400"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> Row {e.row}{e.name ? ` (${e.name})` : ''}: {e.error}</p>)}
              </div>
            )}
            {report.warnings.filter((w) => !w.warning.startsWith('Phone already')).length > 0 && (
              <div className="max-h-24 space-y-1 overflow-auto rounded-xl border border-border/60 p-3 text-xs text-muted-foreground">
                {report.warnings.filter((w) => !w.warning.startsWith('Phone already')).map((w, i) => <p key={i}>Row {w.row}: {w.warning}</p>)}
              </div>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> Fix the rows with errors in Excel and import again — added rows are never duplicated.</p>
            <Button className="w-full rounded-full" onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
