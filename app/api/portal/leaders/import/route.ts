import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { requirePoolManager } from '@/lib/auth/require-staff';
import { writeAuditLog } from '@/lib/audit';
import { parseLeader } from '@/lib/leaders/validation';
import { normalizePhone } from '@/lib/leaders/types';

export const dynamic = 'force-dynamic';

const MAX_ROWS = 500;
const MAX_BYTES = 4 * 1024 * 1024;

const COLUMNS = [
  'Full Name', 'Phone', 'Gender', 'Date of Birth', 'Country', 'City', 'Location', 'Current Status',
  'University', 'Faculty', 'Major', 'Employer', 'Job Title', 'Specialties', 'Details',
] as const;

/** Downloads the blank Excel template (one example row + notes sheet). */
export async function GET() {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Leaders');
  ws.addRow([...COLUMNS]);
  ws.addRow(['Mariam Adel', '01012345678', 'Female', '2002-03-14', 'Egypt', 'Cairo', 'Egypt', 'Studying', 'Cairo University', 'Arts', 'English Literature', '', '', 'Arts & Crafts, Drama', 'Led the arts corner last summer']);
  ws.addRow(['Karim Nabil', '01198765432', 'Male', '1999-10-08', 'Egypt', 'Giza', 'Egypt', 'Working', '', '', '', 'TechWave', 'Developer', 'Games, Leadership', '']);
  ws.addRow(['Dina Mostafa', '+971501234567', 'Female', '2000-04-27', 'UAE', 'Dubai', 'Abroad', 'Both', 'AUC', 'Business', 'Marketing', 'Global Events', 'Coordinator', 'Leadership', 'Available only in July']);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => { c.width = 18; });
  const help = wb.addWorksheet('Instructions');
  [
    'Delete the 3 example rows before importing, or they will be added as real leaders.',
    'Required: Full Name, Phone, Gender, Date of Birth, Country, Location.',
    'Gender: Female or Male.',
    'Date of Birth: a real Excel date or text like 2001-05-20 (also accepts 20/05/2001).',
    'Location: Egypt or Abroad.',
    'Current Status (optional): Studying, Working or Both.',
    'Specialties (optional): comma-separated names matching the Specialties page, e.g. "Sports, First Aid".',
    'Phones that already exist in the pool (or repeat in the file) are skipped, never overwritten.',
    `Max ${MAX_ROWS} rows per file.`,
  ].forEach((t) => help.addRow([t]));
  help.getColumn(1).width = 110;
  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="leaders-import-template.xlsx"',
    },
  });
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as any;
    if (typeof o.text === 'string') return o.text.trim();
    if (o.richText) return o.richText.map((r: any) => r.text).join('').trim();
    if (o.result !== undefined) return String(o.result).trim();
    return '';
  }
  return String(v).trim();
}

function toIsoDate(raw: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const m = raw.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return raw;
}

export async function POST(request: Request) {
  const auth = await requirePoolManager();
  if (!auth.ok) return auth.response;
  const { supabase, userId } = auth;
  try {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded.' }, { status: 400 });
    if (!/\.xlsx$/i.test(file.name)) return NextResponse.json({ error: 'Upload an .xlsx Excel file (use the template).' }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large (max 4 MB).' }, { status: 413 });

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as any);
    const ws = wb.worksheets[0];
    if (!ws) return NextResponse.json({ error: 'The workbook is empty.' }, { status: 400 });

    const headerRow = ws.getRow(1);
    const col: Record<string, number> = {};
    headerRow.eachCell((cell, n) => { col[cellText(cell.value).toLowerCase()] = n; });
    for (const need of ['full name', 'phone', 'gender', 'date of birth', 'country', 'location']) {
      if (!col[need]) return NextResponse.json({ error: `Missing column "${need}". Download the template and keep its headers.` }, { status: 400 });
    }
    const get = (row: ExcelJS.Row, name: string) => (col[name] ? cellText(row.getCell(col[name]).value) : '');

    if (ws.rowCount - 1 > MAX_ROWS) return NextResponse.json({ error: `Too many rows (max ${MAX_ROWS}).` }, { status: 400 });

    const { data: specs } = await supabase.from('leader_specialties').select('id, name').eq('is_active', true);
    const specByName = new Map((specs ?? []).map((s: any) => [s.name.toLowerCase(), s.id as string]));
    const { data: existing } = await supabase.from('leaders').select('normalized_phone');
    const seen = new Set((existing ?? []).map((r: any) => r.normalized_phone as string));

    const errors: { row: number; name: string; error: string }[] = [];
    const warnings: { row: number; name: string; warning: string }[] = [];
    let created = 0, duplicates = 0, blank = 0;

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const name = get(row, 'full name');
      if (!name && !get(row, 'phone')) { blank++; continue; }
      const gender = get(row, 'gender').toLowerCase();
      const loc = get(row, 'location').toLowerCase();
      const status = get(row, 'current status').toLowerCase();
      const payload = {
        full_name: name,
        phone: get(row, 'phone'),
        gender,
        date_of_birth: toIsoDate(get(row, 'date of birth')),
        country: get(row, 'country'),
        city: get(row, 'city'),
        location_status: loc,
        current_status: status || null,
        university: get(row, 'university'), faculty: get(row, 'faculty'), major: get(row, 'major'),
        employer: get(row, 'employer'), job_title: get(row, 'job title'),
        additional_details: get(row, 'details'),
      };
      const parsed = parseLeader(payload, false);
      if (!parsed.ok) { errors.push({ row: r, name, error: parsed.error }); continue; }
      const norm = normalizePhone(parsed.data.phone!);
      if (seen.has(norm)) { duplicates++; warnings.push({ row: r, name, warning: 'Phone already exists — skipped.' }); continue; }

      const { data: leader, error } = await supabase.from('leaders').insert({ ...parsed.data, created_by: userId, updated_by: userId }).select('id').single();
      if (error || !leader) { errors.push({ row: r, name, error: error?.message ?? 'Insert failed' }); continue; }
      seen.add(norm);
      created++;

      const wanted = get(row, 'specialties').split(',').map((s) => s.trim()).filter(Boolean);
      const ids: string[] = [];
      for (const w of wanted) {
        const id = specByName.get(w.toLowerCase());
        if (id) ids.push(id); else warnings.push({ row: r, name, warning: `Unknown specialty "${w}" ignored.` });
      }
      if (ids.length) await supabase.from('leader_specialty_assignments').insert(ids.map((sid) => ({ leader_id: leader.id, specialty_id: sid, assigned_by: userId })));
    }

    await writeAuditLog(supabase, userId, 'leaders_imported', 'leader_pool', userId, { file: file.name, created, duplicates, errors: errors.length });
    return NextResponse.json({ created, duplicates, blank, errors, warnings });
  } catch (err) {
    console.error('[leaders import]', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Import failed' }, { status: 500 });
  }
}
