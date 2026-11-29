import { CampLeadersPanel } from '@/components/leaders/camp-leaders-panel';
import { requireDirectorPage } from '@/lib/leaders/page-guard';

export const metadata = { title: 'My Camp Roster — YWCA Camp Portal' };
export const dynamic = 'force-dynamic';

export default async function DirectorRosterPage() {
  const { campId } = await requireDirectorPage();
  if (!campId) return <p className="p-8 text-muted-foreground">No camp is assigned to your account.</p>;
  return (
    <div>
      <h1 className="mb-6 font-display text-2xl font-extrabold text-foreground sm:text-3xl">My Camp Roster</h1>
      <CampLeadersPanel
        rosterUrl="/api/portal/director/camp-roster"
        removeUrl={(id) => `/api/portal/director/camp-roster/${id}/remove`}
        directoryUrl="/api/portal/director/leaders"
        profileBase="/portal/director/leaders"
      />
    </div>
  );
}
