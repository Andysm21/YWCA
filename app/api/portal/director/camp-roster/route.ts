import { NextResponse } from 'next/server';
import { requireDirector } from '@/lib/auth/require-staff';
import { assignLeader, attendanceFromBody, loadCampRoster } from '@/lib/leaders/assign';

export const dynamic = 'force-dynamic';

/** The Director's own camp roster. The camp comes from the server-side Director link, never from the request. */
export async function GET(request: Request) {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  const data = await loadCampRoster(auth.supabase, auth.campId, new URL(request.url).searchParams.get('history') === '1');
  if (!data) return NextResponse.json({ error: 'Camp not found' }, { status: 404 });
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  if (typeof body?.leader_id !== 'string') return NextResponse.json({ error: 'leader_id is required' }, { status: 400 });
  const res = await assignLeader(auth.supabase, auth.userId, body.leader_id, auth.campId, attendanceFromBody(body));
  if (!res.ok) return res.response;
  return NextResponse.json({ assignment: res.assignment, overTarget: res.overTarget }, { status: 201 });
}
