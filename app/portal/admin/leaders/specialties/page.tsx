import { SpecialtiesManager } from '@/components/leaders/specialties-manager';
import { requirePoolPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'Specialties — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function SpecialtiesPage() {
  await requirePoolPage();
  return <SpecialtiesManager />;
}
