import { NextResponse } from 'next/server';
import { requireDirector } from '@/lib/auth/require-staff';
import { buildLeaderListResponse } from '@/lib/leaders/server';

export const dynamic = 'force-dynamic';

/** Read-only directory for a Camp Director. RLS already limits them to ACTIVE profiles and no internal notes. */
export async function GET(request: Request) {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    url.searchParams.delete('profile'); // Directors only ever see active leaders
    return NextResponse.json(await buildLeaderListResponse(auth.supabase, url));
  } catch (err) {
    console.error('[director leaders]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Failed to load leaders' }, { status: 500 });
  }
}
