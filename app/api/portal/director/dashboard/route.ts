import { NextResponse } from 'next/server';
import { requireDirector } from '@/lib/auth/require-staff';
import { loadCampRoster } from '@/lib/leaders/assign';
import { getDirectorCampAnalytics } from '@/lib/leaders/director-analytics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  const [roster, analytics] = await Promise.all([loadCampRoster(auth.supabase, auth.campId), getDirectorCampAnalytics(auth.campId)]);
  if (!roster) return NextResponse.json({ error: 'Camp not found' }, { status: 404 });
  return NextResponse.json({ camp: roster.camp, leaders: { assigned: roster.assigned, required: roster.required, remaining: roster.remaining, state: roster.state }, analytics });
}
