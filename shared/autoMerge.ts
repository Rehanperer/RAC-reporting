import type { LockableSectionKey, ReportData, ReportLocks } from './types.js';

export interface ThreeWayMergeResult {
  merged: ReportData;
  remoteAppliedFields: string[];
  localKeptFields: string[];
  conflicts: string[];
  hadRemoteChanges: boolean;
}

function stableJson(val: unknown): string {
  return JSON.stringify(val ?? null);
}

const SCALAR_FIELD_LABELS: Array<[keyof ReportData, string]> = [
  ['title', 'Report Title'],
  ['currency', 'Currency'],
  ['projectName', 'Project Name'],
  ['projectType', 'Project Type'],
  ['clubs', 'Participating Clubs'],
  ['projectDate', 'Project Date'],
  ['projectInitiatedDate', 'Initiated Date'],
  ['venue', 'Venue'],
  ['avenue', 'Primary Avenue'],
  ['secondaryAvenue', 'Secondary Avenue'],
  ['projectDescription', 'Project Description'],
  ['focusArea1', 'Focus Area 1'],
  ['focusArea2', 'Focus Area 2'],
  ['focusArea3', 'Focus Area 3'],
  ['overallGoalsAndTakeaways', 'Overall Goals & Takeaways'],
  ['objective1', 'Objective 1'],
  ['objective2', 'Objective 2'],
  ['objective3', 'Objective 3'],
  ['howObjective1Met', 'How Objective 1 Was Met'],
  ['howObjective2Met', 'How Objective 2 Was Met'],
  ['howObjective3Met', 'How Objective 3 Was Met'],
  ['otherGoals', 'Other Goals'],
  ['dscAttendance', 'DSC Attendance'],
  ['projectPlanning', 'Project Planning'],
  ['shortTermOutcomes', 'Short-Term Outcomes'],
  ['longTermOutcomes', 'Long-Term Outcomes'],
  ['scopeForImprovement', 'Scope for Improvement'],
  ['photoLayoutMode', 'Photo Layout Mode'],
  ['photoPreset', 'Photo Grid Preset'],
];

/**
 * Row-ID aware 3-way merge for structured tables (committee, attendance, finance, PR links, photos).
 * Concurrent additions or edits to DIFFERENT rows merge cleanly with zero conflicts!
 */
function mergeIdArray<T extends { id: string }>(
  baseArr: T[],
  localArr: T[],
  remoteArr: T[],
  label: string,
  remoteApplied: string[],
  localKept: string[],
  conflicts: string[]
): T[] {
  const bJson = stableJson(baseArr);
  const lJson = stableJson(localArr);
  const rJson = stableJson(remoteArr);

  if (lJson === rJson) return structuredClone(localArr);
  if (lJson === bJson) {
    remoteApplied.push(label);
    return structuredClone(remoteArr);
  }
  if (rJson === bJson) {
    localKept.push(label);
    return structuredClone(localArr);
  }

  const baseMap = new Map(baseArr.map((item) => [item.id, item]));
  const localMap = new Map(localArr.map((item) => [item.id, item]));
  const remoteMap = new Map(remoteArr.map((item) => [item.id, item]));

  // Preserve order: start from remote order, append newly added local rows
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const r of remoteArr) {
    if (!seen.has(r.id)) {
      seen.add(r.id);
      orderedIds.push(r.id);
    }
  }
  for (const l of localArr) {
    if (!seen.has(l.id)) {
      seen.add(l.id);
      orderedIds.push(l.id);
    }
  }

  const merged: T[] = [];
  let tookRemote = false;
  let keptLocal = false;
  let hadConflict = false;

  for (const id of orderedIds) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);

    if (b && l && r) {
      const bj = stableJson(b);
      const lj = stableJson(l);
      const rj = stableJson(r);
      if (lj === rj) {
        merged.push(structuredClone(l));
      } else if (lj === bj) {
        merged.push(structuredClone(r));
        tookRemote = true;
      } else if (rj === bj) {
        merged.push(structuredClone(l));
        keptLocal = true;
      } else {
        // Both modified the exact same row differently -> flag conflict, preserve local edit
        merged.push(structuredClone(l));
        hadConflict = true;
      }
    } else if (!b && l && !r) {
      // Added locally
      merged.push(structuredClone(l));
      keptLocal = true;
    } else if (!b && !l && r) {
      // Added remotely
      merged.push(structuredClone(r));
      tookRemote = true;
    } else if (!b && l && r) {
      if (stableJson(l) === stableJson(r)) {
        merged.push(structuredClone(l));
      } else {
        merged.push(structuredClone(l));
        hadConflict = true;
      }
    } else if (b && !l && r) {
      // Deleted locally; only conflict if remote edited it
      if (stableJson(b) !== stableJson(r)) {
        merged.push(structuredClone(r));
        hadConflict = true;
      } else {
        keptLocal = true;
      }
    } else if (b && l && !r) {
      // Deleted remotely; only conflict if local edited it
      if (stableJson(b) !== stableJson(l)) {
        merged.push(structuredClone(l));
        hadConflict = true;
      } else {
        tookRemote = true;
      }
    }
  }

  if (hadConflict) conflicts.push(label);
  else {
    if (tookRemote) remoteApplied.push(label);
    if (keptLocal) localKept.push(label);
  }
  return merged;
}

function mergeTuple3(
  base: [string, string, string],
  local: [string, string, string],
  remote: [string, string, string],
  label: string,
  remoteApplied: string[],
  localKept: string[],
  conflicts: string[]
): [string, string, string] {
  const out: [string, string, string] = [local[0] || '', local[1] || '', local[2] || ''];
  let tookRemote = false;
  let keptLocal = false;
  let hadConflict = false;

  for (let i = 0; i < 3; i++) {
    const b = base[i] || '';
    const l = local[i] || '';
    const r = remote[i] || '';
    if (l === r) {
      out[i] = l;
    } else if (l === b) {
      out[i] = r;
      tookRemote = true;
    } else if (r === b) {
      out[i] = l;
      keptLocal = true;
    } else {
      out[i] = l;
      hadConflict = true;
    }
  }

  if (hadConflict) conflicts.push(label);
  else {
    if (tookRemote) remoteApplied.push(label);
    if (keptLocal) localKept.push(label);
  }
  return out;
}

/**
 * Performs a deterministic 3-way field-level merge between `base` (last cloud version known locally),
 * `local` (user's live draft), and `remote` (newest cloud version saved by a teammate).
 *
 * Non-overlapping edits (different sections, different fields, different SDGs, or different table rows)
 * auto-merge cleanly with `conflicts.length === 0`.
 */
export function threeWayMergeReports(
  base: ReportData,
  local: ReportData,
  remote: ReportData
): ThreeWayMergeResult {
  const remoteAppliedFields: string[] = [];
  const localKeptFields: string[] = [];
  const conflicts: string[] = [];

  const merged: ReportData = structuredClone(local);
  // Advance cloud concurrency cursor to remote's latest version
  merged.version = remote.version ?? local.version;
  merged.updatedAt = remote.updatedAt || local.updatedAt;
  merged.updatedBy = remote.updatedBy || local.updatedBy;

  // 1. Scalar fields
  for (const [key, label] of SCALAR_FIELD_LABELS) {
    const b = base[key];
    const l = local[key];
    const r = remote[key];
    if (l === r) continue;
    if (l === b) {
      (merged as unknown as Record<string, unknown>)[key] = r;
      remoteAppliedFields.push(label);
    } else if (r === b) {
      localKeptFields.push(label);
    } else {
      conflicts.push(label);
    }
  }

  // 2. SDG 1..17 per-key merge
  const mergedSdgs: Record<number, string> = {};
  let sdgRemote = false;
  let sdgLocal = false;
  let sdgConflict = false;
  for (let n = 1; n <= 17; n++) {
    const b = base.sdgSelections?.[n] || '';
    const l = local.sdgSelections?.[n] || '';
    const r = remote.sdgSelections?.[n] || '';
    let val = l;
    if (l === r) val = l;
    else if (l === b) {
      val = r;
      sdgRemote = true;
    } else if (r === b) {
      val = l;
      sdgLocal = true;
    } else {
      val = l;
      sdgConflict = true;
    }
    if (val) mergedSdgs[n] = val;
  }
  merged.sdgSelections = mergedSdgs;
  if (sdgConflict) conflicts.push('SDGs (1–17)');
  else {
    if (sdgRemote) remoteAppliedFields.push('SDGs (1–17)');
    if (sdgLocal) localKeptFields.push('SDGs (1–17)');
  }

  // 3. Fixed 3-slot tuples
  merged.rotaryFocusAreas = mergeTuple3(
    base.rotaryFocusAreas,
    local.rotaryFocusAreas,
    remote.rotaryFocusAreas,
    'Rotary Focus Areas',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.chairs = mergeTuple3(
    base.chairs,
    local.chairs,
    remote.chairs,
    'Project Chairs',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );

  // 4. Structured row-ID tables
  merged.committee = mergeIdArray(
    base.committee ?? [],
    local.committee ?? [],
    remote.committee ?? [],
    'Project Committee',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.rotaractAttendance = mergeIdArray(
    base.rotaractAttendance ?? [],
    local.rotaractAttendance ?? [],
    remote.rotaractAttendance ?? [],
    'Rotaract Attendance',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.otherAttendance = mergeIdArray(
    base.otherAttendance ?? [],
    local.otherAttendance ?? [],
    remote.otherAttendance ?? [],
    'Other Attendance',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.incomes = mergeIdArray(
    base.incomes ?? [],
    local.incomes ?? [],
    remote.incomes ?? [],
    'Incomes',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.expenses = mergeIdArray(
    base.expenses ?? [],
    local.expenses ?? [],
    remote.expenses ?? [],
    'Expenses',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.prLinks = mergeIdArray(
    base.prLinks ?? [],
    local.prLinks ?? [],
    remote.prLinks ?? [],
    'PR Links',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );
  merged.photos = mergeIdArray(
    base.photos ?? [],
    local.photos ?? [],
    remote.photos ?? [],
    'Photographs',
    remoteAppliedFields,
    localKeptFields,
    conflicts
  );

  // 5. String list fields (PR Timeline, Beneficiaries, Partners)
  const listFields: Array<['prPlanTimeline' | 'beneficiaries' | 'partners', string]> = [
    ['prPlanTimeline', 'PR Plan & Timeline'],
    ['beneficiaries', 'Beneficiaries'],
    ['partners', 'Partners'],
  ];
  for (const [k, label] of listFields) {
    const bj = stableJson(base[k]);
    const lj = stableJson(local[k]);
    const rj = stableJson(remote[k]);
    if (lj === rj) continue;
    if (lj === bj) {
      merged[k] = structuredClone(remote[k]);
      remoteAppliedFields.push(label);
    } else if (rj === bj) {
      localKeptFields.push(label);
    } else {
      conflicts.push(label);
    }
  }

  // 6. Annual Report Summary (per-property merge)
  const summaryKeys = [
    'keepInstructions',
    'chairsOverride',
    'totalParticipantsOverride',
    'totalVolunteerHoursOverride',
    'sdgsMetOverride',
    'shortDescription',
  ] as const;
  let sumRemote = false;
  let sumLocal = false;
  let sumConflict = false;
  for (const sk of summaryKeys) {
    const b = base.annualSummary?.[sk];
    const l = local.annualSummary?.[sk];
    const r = remote.annualSummary?.[sk];
    if (l === r) continue;
    if (l === b) {
      (merged.annualSummary as unknown as Record<string, unknown>)[sk] = r;
      sumRemote = true;
    } else if (r === b) {
      sumLocal = true;
    } else {
      sumConflict = true;
    }
  }
  if (sumConflict) conflicts.push('Annual Report Summary');
  else {
    if (sumRemote) remoteAppliedFields.push('Annual Report Summary');
    if (sumLocal) localKeptFields.push('Annual Report Summary');
  }

  // 7. Design config (3-way check)
  const dbj = stableJson(base.design);
  const dlj = stableJson(local.design);
  const drj = stableJson(remote.design);
  if (dlj !== drj) {
    if (dlj === dbj) {
      merged.design = structuredClone(remote.design);
      remoteAppliedFields.push('Design Mode');
    } else if (drj === dbj) {
      localKeptFields.push('Design Mode');
    } else {
      conflicts.push('Design Mode');
    }
  }

  // 8. Locks (always respect remote governance lock changes per section)
  const bLocks = base.locks ?? {};
  const lLocks = local.locks ?? {};
  const rLocks = remote.locks ?? {};
  const nextLocks: ReportLocks = {
    reportLocked:
      stableJson(lLocks.reportLocked) === stableJson(bLocks.reportLocked)
        ? (rLocks.reportLocked ?? null)
        : (lLocks.reportLocked ?? null),
    sections: {},
  };
  const allSecKeys = new Set<LockableSectionKey>([
    ...(Object.keys(bLocks.sections ?? {}) as LockableSectionKey[]),
    ...(Object.keys(lLocks.sections ?? {}) as LockableSectionKey[]),
    ...(Object.keys(rLocks.sections ?? {}) as LockableSectionKey[]),
  ]);
  for (const sk of allSecKeys) {
    const bSec = bLocks.sections?.[sk];
    const lSec = lLocks.sections?.[sk];
    const rSec = rLocks.sections?.[sk];
    const chosen =
      stableJson(lSec) === stableJson(bSec) ? rSec : lSec;
    if (chosen) {
      nextLocks.sections![sk] = structuredClone(chosen);
    }
  }
  if (stableJson(lLocks) !== stableJson(rLocks) && stableJson(lLocks) === stableJson(bLocks)) {
    remoteAppliedFields.push('Section Locks');
  }
  merged.locks = nextLocks;

  return {
    merged,
    remoteAppliedFields,
    localKeptFields,
    conflicts,
    hadRemoteChanges: remoteAppliedFields.length > 0,
  };
}
