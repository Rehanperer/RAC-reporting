import { describe, expect, it, vi } from 'vitest';
import { createEmptyReport, type ReportData } from '../../../shared/types.js';
import {
  GROQ_AI_TOOLS,
  WRITING_STYLES,
  buildRotaractSystemPrompt,
  buildWorkspaceSnapshot,
} from '../../../shared/aiTypes.js';
import { getTemplateMetadata } from '../docx/templateParser.js';
import { executeAiAction, type AiActionContext } from '../../../client/src/components/ai/aiActionExecutor.js';

describe('Rotaract AI Copilot — Snapshot, Prompt, Tool Schemas & Action Executor', () => {
  it('1. Builds accurate workspace snapshot with live totals, audit summary, and official 17-SDG catalog', async () => {
    const metadata = await getTemplateMetadata(true);
    const rep = createEmptyReport('rep_ai_1', 'Green Campus Drive');
    rep.projectName = 'Green Campus Drive';
    rep.avenue = 'Community Service';
    rep.projectDescription = '<p><strong>120 trees</strong> planted with <em>students</em>.</p>';
    rep.committee = [
      { id: 'c1', name: 'Nimal Perera', role: 'Chair', volunteerHours: '6' },
      { id: 'c2', name: 'Kavindi Silva', role: 'PR Lead', volunteerHours: '4.5' },
    ];
    rep.rotaractAttendance = [{ id: 'ra1', clubName: 'RAC ECU', count: '30' }];
    rep.dscAttendance = '2';
    rep.incomes = [{ id: 'i1', what: 'Sponsor', date: '2026-06-01', amount: '50000' }];
    rep.expenses = [{ id: 'e1', what: 'Saplings', date: '2026-06-02', amount: '35000' }];

    const otherRep = createEmptyReport('rep_ai_2', 'Pink Tag');
    otherRep.projectName = 'The Pink Tag';

    const snap = buildWorkspaceSnapshot({
      activeReport: rep,
      reports: [rep, otherRep],
      metadata,
      activeSection: 'sec02',
      appMode: 'data',
      focusMode: false,
      memberName: 'Rehan',
      directoryMembers: ['Nimal Perera (Chair)'],
      directoryClubs: ['RAC ECU'],
      directoryPartners: ['Eco Lanka [partner]'],
    });

    expect(snap.activeReport.projectDescription).toBe('120 trees planted with students.');
    expect(snap.totals.totalVolunteerHours).toBe(10.5);
    expect(snap.totals.totalParticipants).toBe(32);
    expect(snap.totals.netBalance).toBe(15000);
    expect(snap.savedReports).toHaveLength(2);
    expect(snap.templateOptions?.sdgCatalog).toHaveLength(17);
    expect(snap.templateOptions?.avenues.length).toBeGreaterThan(3);
    expect(snap.audit.completionPct).toBeGreaterThan(0);
  });

  it('2. Builds Rotaract District 3220 system prompt across all writing styles with SDG catalog', async () => {
    const metadata = await getTemplateMetadata(true);
    const rep = createEmptyReport('rep_ai_prompt', 'Clean Coastline');
    rep.projectName = 'Clean Coastline';
    const snap = buildWorkspaceSnapshot({
      activeReport: rep,
      reports: [rep],
      metadata,
      activeSection: 'sec01',
      appMode: 'data',
      focusMode: false,
      directoryMembers: [],
      directoryClubs: [],
      directoryPartners: [],
    });

    for (const style of WRITING_STYLES) {
      const prompt = buildRotaractSystemPrompt(snap, style.id);
      expect(prompt).toContain('District 3220');
      expect(prompt).toContain(style.label);
      expect(prompt).toContain('SDG 13');
      expect(prompt).toContain('Clean Coastline');
      expect(prompt).toContain('Guided Interview');
    }
  });

  it('3. Validates all 15 Groq tool schemas are flat, unique, and free of unsupported JSON Schema unions', () => {
    expect(GROQ_AI_TOOLS).toHaveLength(15);
    const seen = new Set<string>();
    for (const tool of GROQ_AI_TOOLS) {
      expect(tool.type).toBe('function');
      expect(tool.function.name).toMatch(/^[a-z0-9_]+$/);
      expect(seen.has(tool.function.name)).toBe(false);
      seen.add(tool.function.name);
      expect(tool.function.description.length).toBeGreaterThan(15);
      expect(tool.function.parameters.type).toBe('object');
      const serialized = JSON.stringify(tool.function.parameters);
      expect(serialized).not.toContain('"oneOf"');
      expect(serialized).not.toContain('"anyOf"');
    }
  });

  it('4. Executes AI tools cleanly: rich fields, fuzzy SDG & Rotary Focus matching, tables, report switch & export', async () => {
    const metadata = await getTemplateMetadata(true);
    let current: ReportData = createEmptyReport('rep_exec_1', 'Beach Cleanup');
    const secondRep = createEmptyReport('rep_exec_2', 'The Pink Tag');
    secondRep.projectName = 'The Pink Tag';

    const switchSpy = vi.fn(async (rep: ReportData) => {
      current = rep;
    });
    const exportDocxSpy = vi.fn();
    const selectSectionSpy = vi.fn();

    const ctx: AiActionContext = {
      get activeReport() {
        return current;
      },
      reports: [current, secondRep],
      metadata,
      updateActiveReport: (updater) => {
        current = updater(current);
      },
      handleUpdateDesign: (d) => {
        current = { ...current, design: d };
      },
      handleResetDesign: vi.fn(),
      selectSection: selectSectionSpy,
      setAppMode: vi.fn(),
      setFocusMode: vi.fn(),
      setTheme: vi.fn(),
      switchToReport: switchSpy,
      createNewReport: vi.fn(async () => current),
      duplicateCurrentReport: vi.fn(async () => {}),
      exportDocx: exportDocxSpy,
      exportPdf: vi.fn(),
      exportJson: vi.fn(),
      runAutoFix: vi.fn(),
      openModal: vi.fn(),
    };

    // 4a. Update narrative + fuzzy SDG 14.1 + Rotary focus area
    const resFields = await executeAiAction(
      {
        id: 'tc_1',
        name: 'update_report_fields',
        arguments: {
          projectName: 'Waves of Change 2026',
          avenue: 'community service',
          projectDescription: '<p>Collected <strong>240 kg</strong> of marine plastic.</p>',
          objective1: '**Mobilize 40 volunteers** along Mount Lavinia beach.',
          rotaryFocusArea1: 'supporting the environment',
          sdgUpdates: [{ sdgNumber: 14, subGoal: '14.1' }],
          annualSummaryShortDescription: '<p>Mobilized 40 Rotaractors to clear 240 kg of coastal waste.</p>',
        },
      },
      ctx
    );

    expect(resFields.ok).toBe(true);
    expect(resFields.mutatedReport).toBe(true);
    expect(current.projectName).toBe('Waves of Change 2026');
    expect(current.avenue).toBe('Community Service');
    expect(current.projectDescription).toContain('<strong>240 kg</strong>');
    expect(current.objective1).toContain('<strong>Mobilize 40 volunteers</strong>');
    expect(current.rotaryFocusAreas[0].toLowerCase()).toContain('environment');
    expect(current.sdgSelections[14]).toMatch(/^14\.1/);
    expect(current.annualSummary.shortDescription).toContain('240 kg');

    // 4b. Committee & Finance parsing (cleans "LKR 25,000" -> "25000")
    const resComm = await executeAiAction(
      {
        id: 'tc_2',
        name: 'update_committee_and_attendance',
        arguments: {
          mode: 'replace',
          chair1: 'Rehan Perera',
          committee: [{ name: 'Nimal', role: 'Logistics', volunteerHours: '5 hrs' }],
          rotaractAttendance: [{ clubName: 'RAC ECU', count: '40 members' }],
        },
      },
      ctx
    );
    expect(resComm.ok).toBe(true);
    expect(current.chairs[0]).toBe('Rehan Perera');
    expect(current.committee[0].volunteerHours).toBe('5');
    expect(current.rotaractAttendance[0].count).toBe('40');

    const resFin = await executeAiAction(
      {
        id: 'tc_3',
        name: 'update_finance',
        arguments: {
          mode: 'replace',
          currency: 'LKR',
          incomes: [{ what: 'Club Grant', date: '2026-06-10', amount: 'LKR 25,000' }],
          expenses: [{ what: 'Gloves & Bags', date: '2026-06-11', amount: '12,500.50' }],
        },
      },
      ctx
    );
    expect(resFin.ok).toBe(true);
    expect(current.incomes[0].amount).toBe('25000');
    expect(current.expenses[0].amount).toBe('12500.50');

    // 4c. Switch report by fuzzy name & trigger DOCX export
    const resSwitch = await executeAiAction(
      { id: 'tc_4', name: 'switch_report', arguments: { query: 'pink tag' } },
      ctx
    );
    expect(resSwitch.ok).toBe(true);
    expect(resSwitch.mutatedReport).toBe(false);
    expect(switchSpy).toHaveBeenCalledWith(secondRep);

    const resExp = await executeAiAction(
      { id: 'tc_5', name: 'export_report', arguments: { format: 'docx', skipAudit: false } },
      ctx
    );
    expect(resExp.ok).toBe(true);
    expect(exportDocxSpy).toHaveBeenCalledWith(false);
  });

  it('5. Executes multitasking (split screen, presets, windows), locks, checkpoints, bulk CSV paste & command palette tools', async () => {
    const metadata = await getTemplateMetadata(true);
    let current: ReportData = createEmptyReport('rep_mt_1', 'Green Campus');
    const secondRep = createEmptyReport('rep_mt_2', 'The Pink Tag');
    secondRep.projectName = 'The Pink Tag';

    const openSplitSpy = vi.fn();
    const presetSpy = vi.fn();
    const floatSpy = vi.fn();
    const tileSpy = vi.fn();
    const snapSpy = vi.fn();
    const lockSecSpy = vi.fn();
    const checkpointSpy = vi.fn(async () => {});
    const openHistorySpy = vi.fn();
    const openModalSpy = vi.fn();
    const openBulkSpy = vi.fn();

    const ctx: AiActionContext = {
      get activeReport() {
        return current;
      },
      reports: [current, secondRep],
      metadata,
      updateActiveReport: (updater) => {
        current = updater(current);
      },
      handleUpdateDesign: vi.fn(),
      handleResetDesign: vi.fn(),
      selectSection: vi.fn(),
      setAppMode: vi.fn(),
      setFocusMode: vi.fn(),
      setTheme: vi.fn(),
      switchToReport: vi.fn(async () => {}),
      createNewReport: vi.fn(async () => current),
      duplicateCurrentReport: vi.fn(async () => {}),
      exportDocx: vi.fn(),
      exportPdf: vi.fn(),
      exportJson: vi.fn(),
      runAutoFix: vi.fn(),
      openModal: openModalSpy,
      multitask: {
        toggleSplitEditor: vi.fn(),
        openSplitWith: openSplitSpy,
        applyPreset: presetSpy,
        dockPane: vi.fn(),
        closeDock: vi.fn(),
        openFloating: floatSpy,
        closeFloatingByKind: vi.fn(),
        tileWindows: tileSpy,
        snapActiveFloating: snapSpy,
        openReportTab: vi.fn(),
        closeReportTab: vi.fn(),
        resetLayout: vi.fn(),
      },
      governance: {
        lockSection: lockSecSpy,
        unlockSection: vi.fn(),
        toggleReportLock: vi.fn(),
        saveCheckpoint: checkpointSpy,
        openHistory: openHistorySpy,
      },
      bulkImport: {
        openModal: openBulkSpy,
        applyRows: (mode, built) => {
          if (built.finance) {
            current = {
              ...current,
              expenses: mode === 'replace' ? built.finance : [...current.expenses, ...built.finance],
            };
          }
        },
      },
    };

    // Split screen with fuzzy report match + section
    const rSplit = await executeAiAction(
      {
        id: 'mt_1',
        name: 'control_multitasking',
        arguments: { action: 'open_split', reportQuery: 'pink tag', targetSection: 'sec04', slot: 'right' },
      },
      ctx
    );
    expect(rSplit.ok).toBe(true);
    expect(openSplitSpy).toHaveBeenCalledWith({
      reportId: 'rep_mt_2',
      section: 'sec04',
      slot: 'right',
    });

    // Layout preset + floating scratchpad + tile + snap
    await executeAiAction(
      { id: 'mt_2', name: 'control_multitasking', arguments: { action: 'apply_preset', preset: 'triple_ai' } },
      ctx
    );
    expect(presetSpy).toHaveBeenCalledWith('triple_ai');

    await executeAiAction(
      { id: 'mt_3', name: 'control_multitasking', arguments: { action: 'open_floating', paneKind: 'scratchpad' } },
      ctx
    );
    expect(floatSpy).toHaveBeenCalledWith('scratchpad', { reportId: undefined, section: undefined });

    await executeAiAction(
      { id: 'mt_4', name: 'control_multitasking', arguments: { action: 'tile_windows' } },
      ctx
    );
    expect(tileSpy).toHaveBeenCalled();

    await executeAiAction(
      { id: 'mt_5', name: 'control_multitasking', arguments: { action: 'snap_floating', snapSide: 'float-left' } },
      ctx
    );
    expect(snapSpy).toHaveBeenCalledWith('float-left');

    // Governance: lock Finance as Treasurer, save named checkpoint, open history
    const rLock = await executeAiAction(
      {
        id: 'gov_1',
        name: 'manage_locks_and_history',
        arguments: { action: 'lock_section', section: 'sec04', role: 'Treasurer', note: 'Verified receipts' },
      },
      ctx
    );
    expect(rLock.ok).toBe(true);
    expect(lockSecSpy).toHaveBeenCalledWith('sec04', 'Treasurer', 'Verified receipts');

    await executeAiAction(
      {
        id: 'gov_2',
        name: 'manage_locks_and_history',
        arguments: { action: 'save_checkpoint', note: 'Before Board Review' },
      },
      ctx
    );
    expect(checkpointSpy).toHaveBeenCalledWith('Before Board Review');

    await executeAiAction(
      { id: 'gov_3', name: 'manage_locks_and_history', arguments: { action: 'open_activity' } },
      ctx
    );
    expect(openHistorySpy).toHaveBeenCalledWith('activity');

    // Bulk import: direct pasted CSV into expenses + modal open
    const rBulk = await executeAiAction(
      {
        id: 'bulk_1',
        name: 'bulk_import_table',
        arguments: {
          target: 'expenses',
          mode: 'replace',
          rawData: 'What,Date,Amount\nRefreshments,24/12/2026,"LKR 12,500"\nBanners,2026-12-23,4500',
        },
      },
      ctx
    );
    expect(rBulk.ok).toBe(true);
    expect(rBulk.mutatedReport).toBe(true);
    expect(current.expenses).toHaveLength(2);
    expect(current.expenses[0]).toMatchObject({ what: 'Refreshments', date: '2026-12-24', amount: '12500' });

    await executeAiAction(
      { id: 'bulk_2', name: 'bulk_import_table', arguments: { target: 'committee', mode: 'open_modal' } },
      ctx
    );
    expect(openBulkSpy).toHaveBeenCalledWith('committee');

    // Command palette open
    const rCmd = await executeAiAction(
      { id: 'cmd_1', name: 'open_app_modal', arguments: { modal: 'command_palette' } },
      ctx
    );
    expect(rCmd.ok).toBe(true);
    expect(openModalSpy).toHaveBeenCalledWith('command_palette');

    // Verify enriched snapshot includes locks, multitasking & live collaborators
    current.locks = {
      sections: {
        sec04: { lockedBy: 'Kavindi', lockedAt: '2026-12-24T00:00:00Z', role: 'Treasurer' },
      },
    };
    const snap = buildWorkspaceSnapshot({
      activeReport: current,
      reports: [current, secondRep],
      metadata,
      activeSection: 'sec04',
      appMode: 'data',
      focusMode: false,
      directoryMembers: [],
      directoryClubs: [],
      directoryPartners: [],
      multitasking: {
        openTabsCount: 2,
        leftDock: null,
        rightDock: 'secondary_editor',
        bottomDock: null,
        floatingWindows: ['scratchpad'],
      },
      collaborators: [
        { sessionId: 's1', memberName: 'Kavindi', activeSection: 'sec04', updatedAt: new Date().toISOString() },
        { sessionId: 's2', memberName: 'Self', activeSection: 'sec04', updatedAt: new Date().toISOString(), isSelf: true },
      ],
    });
    expect(snap.locks?.lockedSections).toEqual(['sec04']);
    expect(snap.multitasking?.rightDock).toBe('secondary_editor');
    expect(snap.collaborators).toHaveLength(1);
    expect(snap.collaborators?.[0].memberName).toBe('Kavindi');

    const prompt = buildRotaractSystemPrompt(snap, 'district_citation');
    expect(prompt).toContain('Triple AI Studio');
    expect(prompt).toContain('Kavindi');
    expect(prompt).toContain('sec04');
  });
});
