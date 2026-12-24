import { describe, it, expect } from 'vitest';
import { createDefaultClubDirectory, createEmptyReport } from '../../../shared/types.js';
import {
  computeReportDiff,
  enforceReportLocks,
  getActiveSectionLock,
  isFullReportLocked,
  searchInsideReport,
} from '../../../shared/collab.js';
import {
  analyzeBulkPaste,
  buildBulkImportRows,
  cleanBulkNumber,
  normalizeBulkDate,
  normalizeBulkUrl,
  normalizePrPaid,
  normalizePrPhase,
} from '../../../shared/bulkImport.js';

describe('Section & Full-Report Locking (enforceReportLocks)', () => {
  it('blocks edits to a locked Finance section (incomes, expenses, currency) while allowing unlocked sections', () => {
    const base = createEmptyReport('rep_1', 'Green Campus');
    base.currency = 'LKR';
    base.incomes = [{ id: 'i1', what: 'Grant', date: '2026-10-01', amount: '25000' }];
    base.locks = {
      sections: {
        sec04: {
          lockedBy: 'Kavindi (Treasurer)',
          lockedAt: '2026-10-10T10:00:00Z',
          role: 'Treasurer',
          note: 'Receipts verified',
        },
      },
    };

    const attempted = {
      ...structuredClone(base),
      currency: 'USD' as const,
      incomes: [{ id: 'i1', what: 'Tampered', date: '2026-10-01', amount: '999999' }],
      projectDescription: 'Legitimate edit in Section 02',
    };

    const { safeReport, blockedSections } = enforceReportLocks(base, attempted);
    expect(blockedSections).toContain('sec04');
    expect(safeReport.currency).toBe('LKR');
    expect(safeReport.incomes[0].what).toBe('Grant');
    expect(safeReport.incomes[0].amount).toBe('25000');
    // Unlocked section edit succeeded!
    expect(safeReport.projectDescription).toBe('Legitimate edit in Section 02');
  });

  it('blocks all content edits when Full Report Approval Lock is active, but permits unlocking', () => {
    const base = createEmptyReport('rep_2', 'Annual Blood Drive');
    base.projectName = 'Annual Blood Drive';
    base.venue = 'Colombo Town Hall';
    base.locks = {
      reportLocked: {
        lockedBy: 'Rehan (Secretary)',
        lockedAt: '2026-10-12T12:00:00Z',
        role: 'Secretary',
        note: 'Approved for District Submission',
      },
    };

    expect(isFullReportLocked(base)?.lockedBy).toBe('Rehan (Secretary)');
    expect(getActiveSectionLock(base, 'sec03')?.scope).toBe('report');

    const tampered = {
      ...structuredClone(base),
      venue: 'Changed Venue',
      projectDescription: 'Tampered description',
    };
    const res1 = enforceReportLocks(base, tampered);
    expect(res1.blockedSections.length).toBeGreaterThan(0);
    expect(res1.safeReport.venue).toBe('Colombo Town Hall');
    expect(res1.safeReport.projectDescription).toBe('');

    // Unlocking the report must always be allowed
    const unlocked = {
      ...structuredClone(base),
      locks: { ...base.locks, reportLocked: null },
    };
    const res2 = enforceReportLocks(base, unlocked);
    expect(res2.blockedSections).toEqual([]);
    expect(isFullReportLocked(res2.safeReport)).toBeNull();
  });
});

describe('Version History Diffing & Full-Text Command Search', () => {
  it('computes accurate field-by-field diffs between snapshots', () => {
    const before = createEmptyReport('rep_3', 'Eco Summit');
    before.projectName = 'Eco Summit';
    before.venue = 'ECU Auditorium';
    before.incomes = [{ id: 'i1', what: 'Sponsorship', date: '2026-09-01', amount: '10000' }];

    const after = structuredClone(before);
    expect(computeReportDiff(before, after)).toEqual([]);

    after.venue = 'BMICH Colombo';
    after.sdgSelections = { 13: '13.3: Improve education and awareness on climate change' };
    after.incomes.push({ id: 'i2', what: 'Tickets', date: '2026-09-05', amount: '25000' });
    after.committee = [{ id: 'c1', name: 'Nimal', role: 'Chair', volunteerHours: '8' }];

    const diffs = computeReportDiff(before, after);
    const fields = diffs.map((d) => d.field);
    expect(fields).toContain('Venue');
    expect(fields).toContain('SDGs Selected');
    expect(fields).toContain('Incomes & Expenses');
    expect(fields).toContain('Committee Table');
  });

  it('searches full text across report sections and returns matched section + snippet', () => {
    const rep = createEmptyReport('rep_4', 'Beach Cleanup 2026');
    rep.projectName = 'Beach Cleanup 2026';
    rep.venue = 'Mount Lavinia Beach';
    rep.committee = [{ id: 'c1', name: 'Tharushi Fernando', role: 'PR Lead', volunteerHours: '6' }];
    rep.expenses = [{ id: 'e1', what: 'Biodegradable Garbage Bags', date: '2026-11-01', amount: '4500' }];

    const m1 = searchInsideReport(rep, 'mount lavinia');
    expect(m1?.sectionId).toBe('sec01');
    expect(m1?.fieldLabel).toBe('Venue');

    const m2 = searchInsideReport(rep, 'tharushi');
    expect(m2?.sectionId).toBe('sec03');
    expect(m2?.snippet).toContain('Tharushi Fernando');

    const m3 = searchInsideReport(rep, 'biodegradable');
    expect(m3?.sectionId).toBe('sec04');
    expect(m3?.snippet).toContain('Biodegradable Garbage Bags');

    expect(searchInsideReport(rep, 'nonexistent_xyz')).toBeNull();
  });
});

describe('Smart Excel / Google Sheets Bulk Importer', () => {
  it('parses Excel TSV for committee, detects headers, cleans hours & auto-fills roles from Club Directory', () => {
    const dir = createDefaultClubDirectory();
    dir.members.push({ id: 'm1', name: 'Kavindi Silva', defaultRole: 'PR Coordinator' });

    const paste = [
      'Full Name\tVolunteer Hours\tPosition',
      'Nimal Perera\t6.5 hrs\tLogistics Lead',
      'Kavindi Silva\t5\t',
      '\t\t',
    ].join('\n');

    const parsed = analyzeBulkPaste(paste, 'committee');
    expect(parsed.delimiter).toBe('\t');
    expect(parsed.hasHeader).toBe(true);
    expect(parsed.suggestedMapping.name).toBe(0);
    expect(parsed.suggestedMapping.volunteerHours).toBe(1);
    expect(parsed.suggestedMapping.role).toBe(2);

    const built = buildBulkImportRows({
      target: 'committee',
      rows: parsed.rows,
      mapping: parsed.suggestedMapping,
      directory: dir,
    });

    expect(built.validCount).toBe(2);
    expect(built.committee?.[0]).toMatchObject({
      name: 'Nimal Perera',
      role: 'Logistics Lead',
      volunteerHours: '6.5',
    });
    expect(built.committee?.[1]).toMatchObject({
      name: 'Kavindi Silva',
      role: 'PR Coordinator',
      volunteerHours: '5',
    });
    expect(built.notes.some((n) => n.includes('Club Directory'))).toBe(true);
  });

  it('parses quoted CSV with commas, currency symbols, DD/MM/YYYY, text dates, and Excel serial dates', () => {
    const csv = [
      'Particulars,Paid Date,Amount (LKR)',
      '"Title Sponsor, Eco Lanka Ltd",24/12/2026,"LKR 50,000.50"',
      'Printing & Banners,12 Oct 2026,"Rs. 8,250"',
      'Sound System,46015,12000',
    ].join('\n');

    const parsed = analyzeBulkPaste(csv, 'expenses');
    expect(parsed.delimiter).toBe(',');
    expect(parsed.hasHeader).toBe(true);

    const built = buildBulkImportRows({
      target: 'expenses',
      rows: parsed.rows,
      mapping: parsed.suggestedMapping,
    });

    expect(built.validCount).toBe(3);
    expect(built.finance?.[0]).toMatchObject({
      what: 'Title Sponsor, Eco Lanka Ltd',
      date: '2026-12-24',
      amount: '50000.50',
    });
    expect(built.finance?.[1]).toMatchObject({
      what: 'Printing & Banners',
      date: '2026-10-12',
      amount: '8250',
    });
    expect(built.finance?.[2]).toMatchObject({
      what: 'Sound System',
      date: '2025-12-24',
      amount: '12000',
    });
  });

  it('normalizes PR Links URLs, phases, paid statuses & cleans raw helpers cleanly', () => {
    expect(cleanBulkNumber('LKR 1,234.50')).toBe('1234.50');
    expect(normalizeBulkDate('05/11/2026')).toBe('2026-11-05');
    expect(normalizeBulkUrl('instagram.com/p/abc')).toBe('https://instagram.com/p/abc');
    expect(normalizePrPhase('Teaser countdown')).toBe('Pre PR');
    expect(normalizePrPhase('Live event story')).toBe('PR During Event');
    expect(normalizePrPhase('Recap reel')).toBe('Post PR');
    expect(normalizePrPaid('boosted')).toBe('YES');
    expect(normalizePrPaid('organic')).toBe('NO');

    const paste = 'Link\tStage\tBoosted\ninstagram.com/p/demo\tPre teaser\tNo\nhttps://tiktok.com/@rac/1\tPost recap\tPaid';
    const parsed = analyzeBulkPaste(paste, 'prLinks');
    const built = buildBulkImportRows({
      target: 'prLinks',
      rows: parsed.rows,
      mapping: parsed.suggestedMapping,
    });
    expect(built.validCount).toBe(2);
    expect(built.prLinks?.[0]).toMatchObject({
      url: 'https://instagram.com/p/demo',
      phase: 'Pre PR',
      paid: 'NO',
    });
    expect(built.prLinks?.[1]).toMatchObject({
      url: 'https://tiktok.com/@rac/1',
      phase: 'Post PR',
      paid: 'YES',
    });
    expect(built.notes.some((n) => n.includes('https://'))).toBe(true);
  });
});
