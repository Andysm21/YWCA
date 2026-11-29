import { DirectorLeaders } from '@/components/leaders/director-leaders';
import { requireDirectorPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Leaders Pool — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function DirectorLeadersPage() {
  const { campId } = await requireDirectorPage();
  if (!campId) return <p className="p-8 text-muted-foreground">No camp is assigned to your account.</p>;
  return <DirectorLeaders />;
}
