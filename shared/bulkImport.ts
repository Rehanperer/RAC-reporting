import type {
  AttendanceEntry,
  ClubDirectory,
  CommitteeMember,
  FinanceEntry,
  PrLinkEntry,
} from './types.js';

export type BulkTableTarget =
  | 'committee'
  | 'rotaractAttendance'
  | 'otherAttendance'
  | 'incomes'
  | 'expenses'
  | 'prLinks';

export interface BulkFieldSpec {
  key: string;
  label: string;
  required?: boolean;
  headerHints: string[];
}

export const BULK_TABLE_META: Record<
  BulkTableTarget,
  {
    title: string;
    subtitle: string;
    samplePaste: string;
    fields: BulkFieldSpec[];
  }
> = {
  committee: {
    title: 'Project Committee',
    subtitle: 'Paste from Excel, Google Sheets, or Google Forms (Name, Job Role, Volunteer Hours).',
    samplePaste: 'Name\tJob Role\tHours\nNimal Perera\tLogistics Lead\t6.5\nKavindi Silva\tPR Coordinator\t5',
    fields: [
      { key: 'name', label: 'Member Name', required: true, headerHints: ['name', 'member', 'volunteer', 'full name', 'rotaractor', 'student'] },
      { key: 'role', label: 'Job Role', headerHints: ['role', 'position', 'job', 'task', 'committee', 'designation', 'duty'] },
      { key: 'volunteerHours', label: 'Volunteer Hours', headerHints: ['hour', 'hrs', 'volunteer', 'time', 'duration'] },
    ],
  },
  rotaractAttendance: {
    title: 'Rotaract Club Attendance',
    subtitle: 'Paste club names & participant counts directly from your attendance sheet.',
    samplePaste: 'Club Name\tAttendance\nRotaract Club of Edith Cowan University\t34\nRotaract Club of Colombo Uptown\t12',
    fields: [
      { key: 'clubName', label: 'Rotaract Club Name', required: true, headerHints: ['club', 'rotaract', 'organization', 'name'] },
      { key: 'count', label: 'No. of Attendance', headerHints: ['count', 'attendance', 'participants', 'members', 'no', 'number', 'headcount', 'pax'] },
    ],
  },
  otherAttendance: {
    title: 'Other Project Attendance',
    subtitle: 'Paste Rotary, Interact, corporate, or guest organization attendance counts.',
    samplePaste: 'Organization\tParticipants\nRotary Club of Colombo\t6\nECU Student Guild\t18',
    fields: [
      { key: 'clubName', label: 'Organization / Group', required: true, headerHints: ['organization', 'group', 'club', 'partner', 'school', 'name', 'entity'] },
      { key: 'count', label: 'No. of Attendance', headerHints: ['count', 'attendance', 'participants', 'pax', 'no', 'number', 'guests'] },
    ],
  },
  incomes: {
    title: 'Section 04: Incomes',
    subtitle: 'Paste treasurer income rows (Description, Date, Amount). Currency prefixes & commas are cleaned automatically.',
    samplePaste: 'What\tDate\tAmount\nTitle Sponsorship - Eco Lanka\t2026-10-05\tLKR 50,000\nClub Grant\t08/10/2026\t15,000.00',
    fields: [
      { key: 'what', label: 'Income Description (What?)', required: true, headerHints: ['what', 'item', 'description', 'source', 'income', 'particulars', 'sponsor', 'details'] },
      { key: 'date', label: 'Received Date', headerHints: ['date', 'received', 'day', 'when'] },
      { key: 'amount', label: 'Amount', headerHints: ['amount', 'lkr', 'rs', 'usd', 'cost', 'total', 'value', 'price', 'credit', 'income'] },
    ],
  },
  expenses: {
    title: 'Section 04: Expenses',
    subtitle: 'Paste treasurer expense rows (Description, Date, Amount). Dates & currency symbols are normalized automatically.',
    samplePaste: 'What\tDate\tAmount\nRefreshments & Water\t2026-10-12\tRs. 14,500\nPrinting & Banners\t12/10/2026\t8,250.50',
    fields: [
      { key: 'what', label: 'Expense Description (What?)', required: true, headerHints: ['what', 'item', 'description', 'expense', 'particulars', 'vendor', 'details'] },
      { key: 'date', label: 'Paid Date', headerHints: ['date', 'paid', 'day', 'when'] },
      { key: 'amount', label: 'Amount', headerHints: ['amount', 'lkr', 'rs', 'usd', 'cost', 'total', 'value', 'price', 'debit', 'expense'] },
    ],
  },
  prLinks: {
    title: 'Section 05: PR Links',
    subtitle: 'Paste social media URLs, Phase (Pre/During/Post), and Paid status (YES/NO).',
    samplePaste: 'URL\tPhase\tPaid\nhttps://instagram.com/p/abc123\tPre PR\tNO\ninstagram.com/reel/xyz789\tPost PR\tYES',
    fields: [
      { key: 'url', label: 'PR URL', required: true, headerHints: ['url', 'link', 'post', 'instagram', 'tiktok', 'facebook', 'linkedin', 'social'] },
      { key: 'phase', label: 'Phase (Pre/During/Post)', headerHints: ['phase', 'stage', 'type', 'timing', 'pre', 'during', 'post'] },
      { key: 'paid', label: 'PR Paid (YES/NO)', headerHints: ['paid', 'boost', 'sponsored', 'ad', 'promoted'] },
    ],
  },
};

export interface ParsedTabularGrid {
  delimiter: '\t' | ',' | ';' | '|';
  hasHeader: boolean;
  headers: string[];
  rows: string[][];
  suggestedMapping: Record<string, number>; // fieldKey -> columnIndex (-1 = unmapped)
}

function detectDelimiter(text: string): '\t' | ',' | ';' | '|' {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  const candidates: Array<'\t' | ',' | ';' | '|'> = ['\t', ',', ';', '|'];
  let best: '\t' | ',' | ';' | '|' = '\t';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((line) => line.split(delim).length - 1);
    const total = counts.reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    // Prefer consistent delimiter count per line (and strongly favor tab from Excel/Sheets clipboard)
    const nonZero = counts.filter((c) => c > 0).length;
    const score = total + nonZero * 2 + (delim === '\t' ? 4 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }
  return best;
}

/**
 * RFC-4180 aware delimited parser supporting quoted fields with embedded commas & double quotes.
 */
export function parseDelimitedText(raw: string, delimiter: '\t' | ',' | ';' | '|'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function matchHeaderScore(cell: string, hints: string[]): number {
  const lower = cell.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
  if (!lower) return 0;
  for (const h of hints) {
    if (lower === h) return 10;
    if (lower.includes(h)) return 5;
  }
  return 0;
}

export function analyzeBulkPaste(rawText: string, target: BulkTableTarget): ParsedTabularGrid {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { delimiter: '\t', hasHeader: false, headers: [], rows: [], suggestedMapping: {} };
  }

  const delimiter = detectDelimiter(trimmed);
  const allRows = parseDelimitedText(trimmed, delimiter);
  if (allRows.length === 0) {
    return { delimiter, hasHeader: false, headers: [], rows: [], suggestedMapping: {} };
  }

  const colCount = Math.max(...allRows.map((r) => r.length));
  const padded = allRows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  const spec = BULK_TABLE_META[target];
  const firstRow = padded[0];

  // Check whether Row 1 looks like a header row
  let headerHits = 0;
  for (const cell of firstRow) {
    if (spec.fields.some((f) => matchHeaderScore(cell, f.headerHints) > 0)) {
      headerHits++;
    }
  }
  const hasHeader = padded.length > 1 && headerHits >= Math.min(2, spec.fields.length);
  const headers = hasHeader
    ? firstRow.map((h, i) => h || `Column ${i + 1}`)
    : Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
  const dataRows = hasHeader ? padded.slice(1) : padded;

  // Smart column mapping: score headers first, then fall back to natural column order
  const suggestedMapping: Record<string, number> = {};
  const usedCols = new Set<number>();

  if (hasHeader) {
    for (const f of spec.fields) {
      let bestCol = -1;
      let bestScore = 0;
      headers.forEach((h, colIdx) => {
        if (usedCols.has(colIdx)) return;
        const sc = matchHeaderScore(h, f.headerHints);
        if (sc > bestScore) {
          bestScore = sc;
          bestCol = colIdx;
        }
      });
      if (bestCol >= 0) {
        suggestedMapping[f.key] = bestCol;
        usedCols.add(bestCol);
      }
    }
  }

  // Assign remaining unmapped fields sequentially to unused columns
  spec.fields.forEach((f) => {
    if (suggestedMapping[f.key] !== undefined) return;
    for (let c = 0; c < colCount; c++) {
      if (!usedCols.has(c)) {
        suggestedMapping[f.key] = c;
        usedCols.add(c);
        return;
      }
    }
    suggestedMapping[f.key] = -1;
  });

  return {
    delimiter,
    hasHeader,
    headers,
    rows: dataRows,
    suggestedMapping,
  };
}

export function cleanBulkNumber(raw: string): string {
  const s = (raw || '').trim().replace(/,/g, '');
  if (!s) return '';
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? m[0] : '';
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Normalizes ISO, DD/MM/YYYY, MM/DD/YYYY, "24 Dec 2026", and Excel serial dates (e.g. 46015) -> YYYY-MM-DD.
 */
export function normalizeBulkDate(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';

  // Already YYYY-MM-DD (or YYYY/MM/DD)
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${pad2(Number(iso[2]))}-${pad2(Number(iso[3]))}`;
  }

  // Excel serial number (approx 1990..2099 -> 32874..73050)
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 30000 && serial < 75000) {
      const utcMs = (serial - 25569) * 86400 * 1000;
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      }
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY (defaults to DD/MM/YYYY for Sri Lanka/Commonwealth when both <= 12)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmy) {
    let a = Number(dmy[1]);
    let b = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    let day = a;
    let month = b;
    if (b > 12 && a <= 12) {
      month = a;
      day = b;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  // "24 Dec 2026" or "Dec 24, 2026"
  const text1 = s.match(/^(\d{1,2})\s+([a-zA-Z]+),?\s+(\d{4})$/);
  if (text1 && MONTH_MAP[text1[2].toLowerCase()]) {
    return `${text1[3]}-${pad2(MONTH_MAP[text1[2].toLowerCase()])}-${pad2(Number(text1[1]))}`;
  }
  const text2 = s.match(/^([a-zA-Z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (text2 && MONTH_MAP[text2[1].toLowerCase()]) {
    return `${text2[3]}-${pad2(MONTH_MAP[text2[1].toLowerCase()])}-${pad2(Number(text2[2]))}`;
  }

  return s;
}

export function normalizePrPhase(raw: string): string {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('pre') || s.includes('before') || s.includes('teaser') || s.includes('countdown')) {
    return 'Pre PR';
  }
  if (s.includes('during') || s.includes('live') || s.includes('event')) {
    return 'PR During Event';
  }
  if (s.includes('post') || s.includes('after') || s.includes('recap') || s.includes('thank')) {
    return 'Post PR';
  }
  return raw.trim();
}

export function normalizePrPaid(raw: string): string {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return '';
  if (['yes', 'y', 'true', '1', 'paid', 'boosted', 'sponsored'].includes(s)) return 'YES';
  if (['no', 'n', 'false', '0', 'free', 'organic', 'unpaid'].includes(s)) return 'NO';
  return raw.trim().toUpperCase();
}

export function normalizeBulkUrl(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return `https://${s}`;
  return s;
}

function uid(prefix: string, idx: number): string {
  return `${prefix}_bulk_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
}

export interface BulkImportPreviewResult {
  target: BulkTableTarget;
  committee?: CommitteeMember[];
  attendance?: AttendanceEntry[];
  finance?: FinanceEntry[];
  prLinks?: PrLinkEntry[];
  validCount: number;
  skippedCount: number;
  notes: string[];
}

export function buildBulkImportRows(params: {
  target: BulkTableTarget;
  rows: string[][];
  mapping: Record<string, number>;
  directory?: ClubDirectory;
}): BulkImportPreviewResult {
  const { target, rows, mapping, directory } = params;
  const getCell = (row: string[], key: string): string => {
    const col = mapping[key];
    if (col === undefined || col < 0 || col >= row.length) return '';
    return (row[col] || '').trim();
  };

  let skippedCount = 0;
  const notes: string[] = [];

  if (target === 'committee') {
    const memberByName = new Map(
      (directory?.members ?? []).map((m) => [m.name.trim().toLowerCase(), m.defaultRole])
    );
    let autoFilledRoles = 0;
    const committee: CommitteeMember[] = [];
    rows.forEach((r, idx) => {
      const name = getCell(r, 'name');
      let role = getCell(r, 'role');
      const volunteerHours = cleanBulkNumber(getCell(r, 'volunteerHours'));
      if (!name && !role && !volunteerHours) {
        skippedCount++;
        return;
      }
      if (name && !role) {
        const dirRole = memberByName.get(name.toLowerCase());
        if (dirRole) {
          role = dirRole;
          autoFilledRoles++;
        }
      }
      committee.push({ id: uid('c', idx), name, role, volunteerHours });
    });
    if (autoFilledRoles > 0) {
      notes.push(`Auto-filled ${autoFilledRoles} role(s) from your Club Directory.`);
    }
    return { target, committee, validCount: committee.length, skippedCount, notes };
  }

  if (target === 'rotaractAttendance' || target === 'otherAttendance') {
    const prefix = target === 'rotaractAttendance' ? 'ra' : 'oa';
    const attendance: AttendanceEntry[] = [];
    rows.forEach((r, idx) => {
      const clubName = getCell(r, 'clubName');
      const count = cleanBulkNumber(getCell(r, 'count'));
      if (!clubName && !count) {
        skippedCount++;
        return;
      }
      attendance.push({ id: uid(prefix, idx), clubName, count });
    });
    return { target, attendance, validCount: attendance.length, skippedCount, notes };
  }

  if (target === 'incomes' || target === 'expenses') {
    const prefix = target === 'incomes' ? 'inc' : 'exp';
    const finance: FinanceEntry[] = [];
    rows.forEach((r, idx) => {
      const what = getCell(r, 'what');
      const date = normalizeBulkDate(getCell(r, 'date'));
      const amount = cleanBulkNumber(getCell(r, 'amount'));
      if (!what && !amount) {
        skippedCount++;
        return;
      }
      finance.push({ id: uid(prefix, idx), what, date, amount });
    });
    return { target, finance, validCount: finance.length, skippedCount, notes };
  }

  // prLinks
  const prLinks: PrLinkEntry[] = [];
  let fixedUrls = 0;
  rows.forEach((r, idx) => {
    const rawUrl = getCell(r, 'url');
    const url = normalizeBulkUrl(rawUrl);
    if (rawUrl && url !== rawUrl) fixedUrls++;
    const phase = normalizePrPhase(getCell(r, 'phase'));
    const paid = normalizePrPaid(getCell(r, 'paid'));
    if (!url) {
      skippedCount++;
      return;
    }
    prLinks.push({ id: uid('pr', idx), url, phase, paid });
  });
  if (fixedUrls > 0) {
    notes.push(`Added https:// prefix to ${fixedUrls} bare URL(s).`);
  }
  return { target, prLinks, validCount: prLinks.length, skippedCount, notes };
}
