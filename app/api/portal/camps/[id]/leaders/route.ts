import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { assignLeader, attendanceFromBody, loadCampRoster } from '@/lib/leaders/assign';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const data = await loadCampRoster(auth.supabase, params.id, new URL(request.url).searchParams.get('history') === '1');
  if (!data) return NextResponse.json({ error: 'Camp not found' }, { status: 404 });
  return NextResponse.json(data);
}

/** Assign a leader to ANY camp (managers). The 2-per-season rule is enforced inside Postgres. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  if (typeof body?.leader_id !== 'string') return NextResponse.json({ error: 'leader_id is required' }, { status: 400 });
  const res = await assignLeader(auth.supabase, auth.userId, body.leader_id, params.id, attendanceFromBody(body));
  if (!res.ok) return res.response;
  return NextResponse.json({ assignment: res.assignment, overTarget: res.overTarget }, { status: 201 });
}
