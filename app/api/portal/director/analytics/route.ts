import { NextResponse } from 'next/server';
import { requireDirector } from '@/lib/auth/require-staff';
import { getDirectorCampAnalytics } from '@/lib/leaders/director-analytics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  return NextResponse.json(await getDirectorCampAnalytics(auth.campId));
}
