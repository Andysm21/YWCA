import { NextResponse } from 'next/server';
import { requireDirector } from '@/lib/auth/require-staff';
import { removeAssignment } from '@/lib/leaders/assign';

/** The RPC itself re-checks that the assignment belongs to the caller's own camp. */
export async function POST(request: Request, { params }: { params: { assignmentId: string } }) {
  const auth = await requireDirector();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) || null : null;
  const res = await removeAssignment(auth.supabase, auth.userId, params.assignmentId, reason);
  if (!res.ok) return res.response;
  return NextResponse.json({ assignment: res.assignment });
}
