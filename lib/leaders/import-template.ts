import ExcelJS from 'exceljs';

export const IMPORT_MAX_ROWS = 500;
const VALIDATED_ROWS = 500; // dropdowns/validation are applied to rows 2..501
const ABS = String.fromCharCode(36); // absolute-reference marker used in Excel ranges

export const IMPORT_COLUMNS = [
  'Full Name', 'Phone', 'Gender', 'Date of Birth', 'Location', 'Current Status',
  'University', 'Faculty', 'Major', 'Employer', 'Job Title',
  'Specialty 1', 'Specialty 2', 'Specialty 3', 'Details',
] as const;

export type ExampleRow = (string | null)[];

export const EXAMPLE_ROWS: ExampleRow[] = [
  ['Mariam Adel', '01012345678', 'Female', '2002-03-14', 'Egypt', 'Studying', 'Cairo University', 'Arts', 'English Literature', '', '', 'Arts & Crafts', 'Creative', '', 'Led the arts corner last summer'],
  ['Karim Nabil', '01198765432', 'Male', '1999-10-08', 'Egypt', 'Working', '', '', '', 'TechWave', 'Developer', 'Technology', 'Engineering', '', ''],
  ['Dina Mostafa', '+971501234567', 'Female', '2000-04-27', 'Abroad', 'Both', 'AUC', 'Business', 'Marketing', 'Global Events', 'Coordinator', 'Spiritual', '', '', 'Available only in July'],
];

/**
 * Builds the import workbook. Enum-like columns (Gender, Location, Current Status, Specialty 1-3) are real Excel
 * dropdowns that reject any other value; Date of Birth only accepts real dates; Full Name / Phone must be filled sensibly.
 * `specialties` are the active specialty names from the database, written to a "Lists" sheet the dropdowns read from.
 */
export function buildImportWorkbook(specialties: string[], examples: ExampleRow[] = EXAMPLE_ROWS): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Leaders', { views: [{ state: 'frozen', ySplit: 1 }] });
  const lists = wb.addWorksheet('Lists');
  const help = wb.addWorksheet('Instructions');

  const L: Record<string, string[]> = {
    Gender: ['Female', 'Male'],
    Location: ['Egypt', 'Abroad'],
    'Current Status': ['Studying', 'Working', 'Both'],
    Specialty: specialties.length ? specialties : ['(none yet)'],
  };
  const colLetter: Record<string, string> = {};
  Object.entries(L).forEach(([name, values], i) => {
    lists.getCell(1, i + 1).value = name;
    lists.getCell(1, i + 1).font = { bold: true };
    values.forEach((v, r) => { lists.getCell(r + 2, i + 1).value = v; });
    lists.getColumn(i + 1).width = 22;
    colLetter[name] = String.fromCharCode(65 + i);
  });
  const range = (name: string) => 'Lists!' + ABS + colLetter[name] + ABS + '2:' + ABS + colLetter[name] + ABS + String(L[name].length + 1);

  ws.addRow([...IMPORT_COLUMNS]);
  examples.forEach((r) => ws.addRow(r));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8590C' } };
  head.height = 22;
  IMPORT_COLUMNS.forEach((name, i) => {
    ws.getColumn(i + 1).width = name === 'Details' ? 34 : name === 'Full Name' ? 24 : 18;
  });
  ws.getColumn(2).numFmt = '@'; // phone as text keeps the leading 0
  ws.getColumn(4).numFmt = 'yyyy-mm-dd';

  const listCols: [number, string][] = [[3, 'Gender'], [5, 'Location'], [6, 'Current Status'], [12, 'Specialty'], [13, 'Specialty'], [14, 'Specialty']];
  const required = new Set([3, 5]); // Current status + specialties may be blank
  for (let r = 2; r <= VALIDATED_ROWS + 1; r++) {
    for (const [col, list] of listCols) {
      ws.getCell(r, col).dataValidation = {
        type: 'list', allowBlank: !required.has(col), formulae: [range(list)],
        showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Pick from the list',
        error: 'Choose a value from the dropdown (' + list + ').',
        showInputMessage: true, promptTitle: list, prompt: 'Choose from the dropdown.',
      };
    }
    ws.getCell(r, 4).dataValidation = {
      type: 'date', operator: 'between', allowBlank: false, formulae: [new Date(Date.UTC(1930, 0, 1)), new Date(Date.UTC(2015, 11, 31))],
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid date of birth',
      error: 'Enter a real date, e.g. 2002-03-14 (between 1930 and 2015).',
      showInputMessage: true, promptTitle: 'Date of birth', prompt: 'Format: yyyy-mm-dd',
    };
    ws.getCell(r, 1).dataValidation = {
      type: 'textLength', operator: 'greaterThanOrEqual', formulae: [2], allowBlank: true,
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Name too short', error: 'Enter the full name (at least 2 characters).',
    };
    ws.getCell(r, 2).dataValidation = {
      type: 'textLength', operator: 'between', formulae: [7, 20], allowBlank: true,
      showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Invalid phone', error: 'Enter a phone number of 7-20 characters, e.g. 01012345678 or +971501234567.',
    };
  }

  // Example dates become real date cells so they match the validation
  for (let r = 2; r < 2 + examples.length; r++) {
    const cell = ws.getCell(r, 4);
    if (typeof cell.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cell.value)) cell.value = new Date(cell.value + 'T00:00:00Z');
  }

  [
    'HOW TO FILL THIS SHEET',
    'Required columns: Full Name, Phone, Gender, Date of Birth, Location.',
    'Gender, Location, Current Status and Specialty 1/2/3 are DROPDOWNS - click the cell and pick a value. Anything else is rejected.',
    'Date of Birth must be a real date (type 2002-03-14 or pick a date). Dates outside 1930-2015 are rejected.',
    'Phone: any format is fine (01012345678, +971501234567). The column is Text so Excel keeps the leading 0.',
    'Specialties: up to three, one per column. The dropdown list comes from the Specialties page (see the Lists sheet).',
    'Phones that already exist in the pool, or repeat in the file, are skipped - never overwritten.',
    'Maximum ' + IMPORT_MAX_ROWS + ' rows per file. Save as .xlsx.',
    'Remove the example rows before uploading your real list.',
  ].forEach((t, i) => { const c = help.addRow([t]).getCell(1); if (i === 0) c.font = { bold: true, size: 13 }; });
  help.getColumn(1).width = 120;
  return wb;
}
