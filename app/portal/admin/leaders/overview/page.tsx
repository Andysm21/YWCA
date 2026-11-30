import { LeadersOverview } from '@/components/leaders/leaders-overview';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Camps & Leaders — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function LeadersOverviewPage() {
  await requirePoolPage();
  return <LeadersOverview />;
}
