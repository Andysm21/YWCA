import { normalizePhone } from '@/lib/leaders/types';

const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const opt = (v: unknown, max = 300) => str(v, max) || null;

export type LeaderInput = {
  full_name: string; phone: string; gender: 'female' | 'male'; date_of_birth: string;
  country: string; city: string | null; location_status: 'egypt' | 'abroad';
  current_status: 'studying' | 'working' | 'both' | null;
  university: string | null; faculty: string | null; major: string | null;
  employer: string | null; job_title: string | null; additional_details: string | null;
};

/** Validates a full leader payload (create) or a partial one (patch). Never accepts age — it is always computed from date_of_birth. */
export function parseLeader(body: any, partial: boolean): { ok: true; data: Partial<LeaderInput> } | { ok: false; error: string } {
  const d: Partial<LeaderInput> = {};
  const has = (k: string) => body && Object.prototype.hasOwnProperty.call(body, k);
  const need = (k: string) => !partial || has(k);

  if (need('full_name')) { const v = str(body?.full_name, 200); if (v.length < 2) return { ok: false, error: 'Full name is required.' }; d.full_name = v; }
  if (need('phone')) { const v = str(body?.phone, 40); if (normalizePhone(v).length < 7) return { ok: false, error: 'A valid phone number is required.' }; d.phone = v; }
  if (need('gender')) { if (body?.gender !== 'female' && body?.gender !== 'male') return { ok: false, error: 'Gender is required.' }; d.gender = body.gender; }
  if (need('date_of_birth')) {
    const v = str(body?.date_of_birth, 10);
    const t = Date.parse(v);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(t) || t > Date.now() || t < Date.parse('1930-01-01')) return { ok: false, error: 'A valid date of birth is required.' };
    d.date_of_birth = v;
  }
  if (need('country')) { const v = str(body?.country, 100); if (!v) return { ok: false, error: 'Country is required.' }; d.country = v; }
  if (need('location_status')) { if (body?.location_status !== 'egypt' && body?.location_status !== 'abroad') return { ok: false, error: 'Choose Egypt or Abroad.' }; d.location_status = body.location_status; }
  if (has('city')) d.city = opt(body.city, 100);
  if (has('current_status')) {
    if (body.current_status && !['studying', 'working', 'both'].includes(body.current_status)) return { ok: false, error: 'Invalid current status.' };
    d.current_status = body.current_status || null;
  }
  for (const k of ['university', 'faculty', 'major', 'employer', 'job_title'] as const) if (has(k)) d[k] = opt(body[k], 200);
  if (has('additional_details')) d.additional_details = opt(body.additional_details, 2000);
  return { ok: true, data: d };
}
