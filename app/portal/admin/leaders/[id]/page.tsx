import { LeaderProfile } from '@/components/leaders/leader-profile';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Leader — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function LeaderPage({ params }: { params: { id: string } }) {
  const { role } = await requirePoolPage();
  return <LeaderProfile leaderId={params.id} manager superAdmin={role === 'super_admin'} backHref="/portal/admin/leaders" />;
}
