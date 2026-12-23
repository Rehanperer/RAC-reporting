import { describe, expect, it } from 'vitest';
import { createDefaultClubDirectory, createEmptyReport } from '../../../shared/types.js';
import {
  applySafeAutoFixes,
  countWords,
  detectPrPlatform,
  mergeReportsIntoDirectory,
  runPreSubmissionAudit,
} from '../../../shared/audit.js';

describe('Smart Pre-Submission Audit & Auto-Fix', () => {
  it('flags mandatory fields on an empty report and reports accurate completion %', () => {
    const empty = createEmptyReport('aud-empty');
    const summary = runPreSubmissionAudit(empty);
    expect(summary.mandatoryMissing).toBeGreaterThanOrEqual(15);
    expect(summary.completionPct).toBeLessThan(30);
    expect(summary.issues.some((i) => i.severity === 'info' && i.sectionId === 'sec08')).toBe(true);
  });

  it('catches chronology bugs, unpaired objectives, 0-hour/duplicate committee, finance gaps, and bare PR URLs', () => {
    const rep = createEmptyReport('aud-logic');
    rep.projectName = '  Green Drive  ';
    rep.projectDate = '2026-08-01';
    rep.projectInitiatedDate = '2026-09-01'; // AFTER project date!
    rep.objective2 = 'Plant 200 trees';
    rep.howObjective2Met = ''; // unpaired!
    rep.committee = [
      { id: '1', name: 'Nimal Perera', role: '', volunteerHours: '0' },
      { id: '2', name: 'nimal perera', role: 'Logistics', volunteerHours: '4' },
    ];
    rep.rotaractAttendance = [{ id: '1', clubName: 'RAC ECU', count: '' }];
    rep.incomes = [{ id: '1', what: 'Donation', date: '', amount: '' }];
    rep.expenses = [{ id: '1', what: 'Banners', date: '', amount: '5000' }];
    rep.prLinks = [{ id: '1', url: 'instagram.com/p/abc123', phase: '', paid: '' }];

    const summary = runPreSubmissionAudit(rep);
    const msgs = summary.issues.map((i) => i.message).join('\n');

    expect(msgs).toContain('is after Project Date');
    expect(msgs).toContain('Objective 2 is filled');
    expect(msgs).toContain('Duplicate committee member');
    expect(msgs).toContain('missing a Job Role');
    expect(msgs).toContain('0 or blank volunteer hours');
    expect(msgs).toContain('total attendance is currently 0');
    expect(msgs).toContain('income row(s) are missing');
    expect(msgs).toContain('missing "https://"');

    const { report: fixed, fixedCount } = applySafeAutoFixes(rep);
    expect(fixedCount).toBeGreaterThanOrEqual(2);
    expect(fixed.projectName).toBe('Green Drive');
    expect(fixed.prLinks[0].url).toBe('https://instagram.com/p/abc123');

    const after = runPreSubmissionAudit(fixed);
    expect(after.issues.some((i) => i.message.includes('missing "https://"'))).toBe(false);
  });

  it('counts words and detects PR platforms cleanly', () => {
    expect(countWords('  Hello   world\nfrom Rotaract  ')).toBe(4);
    expect(countWords('')).toBe(0);
    expect(detectPrPlatform('https://www.instagram.com/p/xyz')).toBe('Instagram');
    expect(detectPrPlatform('https://tiktok.com/@club/video/1')).toBe('TikTok');
    expect(detectPrPlatform('https://linkedin.com/posts/abc')).toBe('LinkedIn');
    expect(detectPrPlatform('https://example.org')).toBeNull();
  });

  it('auto-updates Club Directory from reports while ignoring numeric fillers and user-deleted entries', () => {
    const rep = createEmptyReport('dir-sync');
    rep.chairs = ['Amaya Perera', '1', ''];
    rep.committee = [
      { id: '1', name: 'Kasun Silva', role: 'Logistics', volunteerHours: '5' },
      { id: '2', name: '11', role: '1', volunteerHours: '1' },
    ];
    rep.clubs = 'Rotaract Club of Edith Cowan University, Rotaract Club of Colombo';
    rep.beneficiaries = ['Local School Children'];
    rep.partners = ['Eco Partners Ltd'];

    const baseDir = createDefaultClubDirectory();
    baseDir.ignoredKeys = ['partner:eco partners ltd']; // explicitly deleted by user

    const { directory, changed } = mergeReportsIntoDirectory(baseDir, [rep]);
    expect(changed).toBe(true);
    expect(directory.members.map((m) => m.name)).toEqual(['Amaya Perera', 'Kasun Silva']);
    expect(directory.members[1].defaultRole).toBe('Logistics');
    expect(directory.rotaractClubs).toContain('Rotaract Club of Colombo');
    expect(directory.partners.map((p) => p.name)).toEqual(['Local School Children']); // Eco Partners stayed deleted!
  });
});
