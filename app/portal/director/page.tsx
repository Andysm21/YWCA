import { DirectorDashboard } from '@/components/leaders/director-dashboard';
import { requireDirectorPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Camp Director — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function DirectorHome() {
  const { campId } = await requireDirectorPage();
  if (!campId) return <p className="rounded-2xl border border-border/60 p-8 text-muted-foreground">No camp is assigned to your account. Please contact the Super Admin.</p>;
  return <DirectorDashboard />;
}
