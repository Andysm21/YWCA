import { AssignmentHistory } from '@/components/leaders/assignment-history';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Assignment history — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function HistoryPage() {
  await requirePoolPage();
  return <AssignmentHistory />;
}
