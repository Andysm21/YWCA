import { LeadersDirectory } from '@/components/leaders/leaders-directory';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Leaders Pool — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function LeadersPage() {
  const { role } = await requirePoolPage();
  return <LeadersDirectory apiBase="/api/portal/leaders" profileBase="/portal/admin/leaders" manager superAdmin={role === 'super_admin'} />;
}
