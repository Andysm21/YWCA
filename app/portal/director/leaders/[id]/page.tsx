import { LeaderProfile } from '@/components/leaders/leader-profile';
import { requireDirectorPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Leader — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function DirectorLeaderPage({ params }: { params: { id: string } }) {
  await requireDirectorPage();
  return <LeaderProfile leaderId={params.id} manager={false} backHref="/portal/director/leaders" />;
}
