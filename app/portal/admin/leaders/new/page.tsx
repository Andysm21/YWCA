import { LeaderForm } from '@/components/leaders/leader-form';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Add leader — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function NewLeaderPage() {
  await requirePoolPage();
  return (
    <div className="max-w-4xl">
      <h1 className="mb-6 font-display text-2xl font-extrabold text-foreground sm:text-3xl">Add leader</h1>
      <LeaderForm />
    </div>
  );
}
