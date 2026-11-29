import { notFound } from 'next/navigation';
import { LeaderForm } from '@/components/leaders/leader-form';
import { requirePoolPage } from '@/lib/leaders/page-guard';
import { loadLeaderCards } from '@/lib/leaders/server';

export const metadata = { title: 'Edit leader — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function EditLeaderPage({ params }: { params: { id: string } }) {
  const { supabase } = await requirePoolPage();
  const cards = await loadLeaderCards(supabase, null);
  const leader = cards.find((c) => c.id === params.id);
  if (!leader) return notFound();
  const { data: notes } = await supabase.from('leader_internal_notes').select('notes').eq('leader_id', params.id).maybeSingle();
  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 font-display text-2xl font-extrabold text-foreground sm:text-3xl">Edit {leader.full_name}</h1>
      <LeaderForm leader={leader} notes={notes?.notes ?? ''} />
    </div>
  );
}
