import { NextResponse } from 'next/server';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';
const COLOR = /^#[0-9a-fA-F]{6}$/;

export async function GET() {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { data: specialties, error } = await auth.supabase.from('leader_specialties').select('id, name, description, color, is_active, created_at, updated_at').order('name');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const { data: links } = await auth.supabase.from('leader_specialty_assignments').select('specialty_id');
  const usage = new Map<string, number>();
  for (const l of links ?? []) usage.set(l.specialty_id, (usage.get(l.specialty_id) ?? 0) + 1);
  return NextResponse.json({ specialties: (specialties ?? []).map((s) => ({ ...s, leader_count: usage.get(s.id) ?? 0 })) });
}

export async function POST(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const body = await request.json().catch(() => ({}));
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
  if (name.length < 2) return NextResponse.json({ error: 'Specialty name is required.' }, { status: 400 });
  const color = COLOR.test(body?.color ?? '') ? body.color : '#e8622c';
  const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 300) || null : null;
  const { data, error } = await auth.supabase.from('leader_specialties').insert({ name, description, color, created_by: auth.userId }).select('id, name').single();
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'A specialty with this name already exists.' : error.message }, { status: error.code === '23505' ? 409 : 500 });
  await writeAuditLog(auth.supabase, auth.userId, 'specialty_created', 'leader_specialty', data.id, { name });
  return NextResponse.json({ specialty: data }, { status: 201 });
}
