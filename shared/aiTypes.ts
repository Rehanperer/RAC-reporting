import type { ReportData, TemplateMetadata } from './types.js';
import { computeReportTotals } from './types.js';
import { runPreSubmissionAudit } from './audit.js';
import { richTextToPlainText } from './richText.js';

export type WritingStyleId =
  | 'district_citation'
  | 'storytelling'
  | 'executive_metrics'
  | 'academic_sponsor';

export interface WritingStyleSpec {
  id: WritingStyleId;
  label: string;
  shortLabel: string;
  description: string;
  guidance: string;
}

export const WRITING_STYLES: WritingStyleSpec[] = [
  {
    id: 'district_citation',
    label: 'District Citation (Formal)',
    shortLabel: 'Citation',
    description: 'Polished, impact-focused Rotaract District 3220 citation & AGM reporting style.',
    guidance:
      'Write in authoritative, formal third-person Rotaract District 3220 citation prose. Emphasize measurable community impact, alignment with Rotary Avenues of Service & UN SDGs, stakeholder collaboration, sustainability, and clear evidence of how every objective was fulfilled.',
  },
  {
    id: 'storytelling',
    label: 'Storytelling & Inspiring',
    shortLabel: 'Storytelling',
    description: 'Vivid, human-centered narrative capturing community spirit, energy, and fellowship.',
    guidance:
      'Write in vivid, inspiring, human-centered narrative prose that brings the project to life—highlighting participant energy, meaningful beneficiary moments, club fellowship, and emotional resonance while still keeping concrete metrics crystal clear.',
  },
  {
    id: 'executive_metrics',
    label: 'Concise & Metrics-First',
    shortLabel: 'Metrics',
    description: 'Structured, scannable, KPI-driven executive writing with strong bullet points.',
    guidance:
      'Write in sharp, scannable executive style. Lead with bold key takeaways, structured bulleted/numbered points, quantified KPIs (participants, hours, funds, reach), and tight zero-fluff paragraphs.',
  },
  {
    id: 'academic_sponsor',
    label: 'University & Sponsor',
    shortLabel: 'Institutional',
    description: 'Formal institutional style ideal for ECU administration and corporate sponsors.',
    guidance:
      'Write in formal institutional and corporate-partnership prose suited for university leadership, sponsors, and Rotary parent clubs—highlighting governance, strategic outcomes, ROI/value delivered, risk learnings, and long-term continuity.',
  },
];

export interface AiActionCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface AiChatHistoryMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  name?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

export interface AiWorkspaceSnapshot {
  activeSection: string;
  appMode: 'data' | 'design';
  focusMode: boolean;
  memberName?: string;
  activeReport: {
    id: string;
    title: string;
    currency: string;
    projectName: string;
    projectType: string;
    clubs: string;
    projectDate: string;
    projectInitiatedDate: string;
    venue: string;
    avenue: string;
    secondaryAvenue: string;
    projectDescription: string;
    focusArea1: string;
    focusArea2: string;
    focusArea3: string;
    overallGoalsAndTakeaways: string;
    objective1: string;
    objective2: string;
    objective3: string;
    howObjective1Met: string;
    howObjective2Met: string;
    howObjective3Met: string;
    sdgSelections: Record<number, string>;
    rotaryFocusAreas: [string, string, string];
    otherGoals: string;
    chairs: [string, string, string];
    committeeCount: number;
    committeePreview: Array<{ name: string; role: string; volunteerHours: string }>;
    rotaractAttendance: Array<{ clubName: string; count: string }>;
    dscAttendance: string;
    otherAttendance: Array<{ clubName: string; count: string }>;
    incomes: Array<{ what: string; date: string; amount: string }>;
    expenses: Array<{ what: string; date: string; amount: string }>;
    projectPlanning: string;
    prPlanTimeline: string[];
    prLinksCount: number;
    beneficiaries: string[];
    partners: string[];
    shortTermOutcomes: string;
    longTermOutcomes: string;
    scopeForImprovement: string;
    photosCount: number;
    annualSummaryShortDescription: string;
  };
  totals: {
    totalParticipants: number;
    totalVolunteerHours: number;
    totalIncome: number;
    totalExpense: number;
    netBalance: number;
    sdgsMetCount: number;
    sdgsMetSummary: string;
  };
  audit: {
    completionPct: number;
    mandatoryMissing: number;
    qualityWarnings: number;
    topIssues: string[];
  };
  savedReports: Array<{
    id: string;
    title: string;
    projectName: string;
    projectDate: string;
    photosCount: number;
    isActive: boolean;
  }>;
  directoryHint: {
    members: string[];
    rotaractClubs: string[];
    partners: string[];
  };
  templateOptions?: {
    projectTypes: string[];
    avenues: string[];
    secondaryAvenues: string[];
    rotaryFocusAreas: string[];
    prPhases: string[];
    prPaidOptions: string[];
    sdgCatalog: Array<{ number: number; mainGoal: string; sampleTargets: string[] }>;
  };
}

function trunc(raw: string, maxLen = 900): string {
  const plain = richTextToPlainText(raw).trim();
  if (plain.length <= maxLen) return plain;
  return `${plain.slice(0, maxLen)}…`;
}

export function buildWorkspaceSnapshot(params: {
  activeReport: ReportData;
  reports: ReportData[];
  metadata: TemplateMetadata | null;
  activeSection: string;
  appMode: 'data' | 'design';
  focusMode: boolean;
  memberName?: string;
  directoryMembers: string[];
  directoryClubs: string[];
  directoryPartners: string[];
}): AiWorkspaceSnapshot {
  const { activeReport: r, reports, metadata } = params;
  const totals = computeReportTotals(r);
  const audit = runPreSubmissionAudit(r);

  return {
    activeSection: params.activeSection,
    appMode: params.appMode,
    focusMode: params.focusMode,
    memberName: params.memberName,
    activeReport: {
      id: r.id,
      title: r.title,
      currency: r.currency,
      projectName: r.projectName,
      projectType: r.projectType,
      clubs: r.clubs,
      projectDate: r.projectDate,
      projectInitiatedDate: r.projectInitiatedDate,
      venue: r.venue,
      avenue: r.avenue,
      secondaryAvenue: r.secondaryAvenue,
      projectDescription: trunc(r.projectDescription, 1400),
      focusArea1: trunc(r.focusArea1, 350),
      focusArea2: trunc(r.focusArea2, 350),
      focusArea3: trunc(r.focusArea3, 350),
      overallGoalsAndTakeaways: trunc(r.overallGoalsAndTakeaways, 700),
      objective1: trunc(r.objective1, 350),
      objective2: trunc(r.objective2, 350),
      objective3: trunc(r.objective3, 350),
      howObjective1Met: trunc(r.howObjective1Met, 450),
      howObjective2Met: trunc(r.howObjective2Met, 450),
      howObjective3Met: trunc(r.howObjective3Met, 450),
      sdgSelections: r.sdgSelections,
      rotaryFocusAreas: r.rotaryFocusAreas,
      otherGoals: trunc(r.otherGoals, 350),
      chairs: r.chairs,
      committeeCount: r.committee.filter((m) => m.name.trim()).length,
      committeePreview: r.committee
        .filter((m) => m.name.trim())
        .slice(0, 15)
        .map((m) => ({ name: m.name, role: m.role, volunteerHours: m.volunteerHours })),
      rotaractAttendance: r.rotaractAttendance
        .filter((a) => a.clubName.trim() || a.count.trim())
        .slice(0, 12)
        .map((a) => ({ clubName: a.clubName, count: a.count })),
      dscAttendance: r.dscAttendance,
      otherAttendance: r.otherAttendance
        .filter((a) => a.clubName.trim() || a.count.trim())
        .slice(0, 10)
        .map((a) => ({ clubName: a.clubName, count: a.count })),
      incomes: r.incomes
        .filter((i) => i.what.trim() || i.amount.trim())
        .slice(0, 12)
        .map((i) => ({ what: i.what, date: i.date, amount: i.amount })),
      expenses: r.expenses
        .filter((e) => e.what.trim() || e.amount.trim())
        .slice(0, 12)
        .map((e) => ({ what: e.what, date: e.date, amount: e.amount })),
      projectPlanning: trunc(r.projectPlanning, 900),
      prPlanTimeline: r.prPlanTimeline.filter((t) => t.trim()).slice(0, 12),
      prLinksCount: r.prLinks.filter((l) => l.url.trim()).length,
      beneficiaries: r.beneficiaries.filter((b) => b.trim()).slice(0, 12),
      partners: r.partners.filter((p) => p.trim()).slice(0, 12),
      shortTermOutcomes: trunc(r.shortTermOutcomes, 600),
      longTermOutcomes: trunc(r.longTermOutcomes, 600),
      scopeForImprovement: trunc(r.scopeForImprovement, 600),
      photosCount: r.photos.length,
      annualSummaryShortDescription: trunc(r.annualSummary.shortDescription, 600),
    },
    totals: {
      totalParticipants: totals.totalParticipants,
      totalVolunteerHours: totals.totalVolunteerHours,
      totalIncome: totals.totalIncome,
      totalExpense: totals.totalExpense,
      netBalance: totals.netBalance,
      sdgsMetCount: totals.sdgsMetCount,
      sdgsMetSummary: totals.sdgsMetSummary,
    },
    audit: {
      completionPct: audit.completionPct,
      mandatoryMissing: audit.mandatoryMissing,
      qualityWarnings: audit.qualityWarnings,
      topIssues: audit.issues
        .filter((i) => i.severity !== 'info')
        .slice(0, 12)
        .map((i) => `[${i.sectionLabel}] ${i.field}: ${i.message}`),
    },
    savedReports: reports.slice(0, 25).map((rep) => ({
      id: rep.id,
      title: rep.title,
      projectName: rep.projectName,
      projectDate: rep.projectDate,
      photosCount: rep.photos.length,
      isActive: rep.id === r.id,
    })),
    directoryHint: {
      members: params.directoryMembers.slice(0, 20),
      rotaractClubs: params.directoryClubs.slice(0, 12),
      partners: params.directoryPartners.slice(0, 15),
    },
    templateOptions: metadata
      ? {
          projectTypes: metadata.projectTypes.map((o) => o.value),
          avenues: metadata.avenues.map((o) => o.value),
          secondaryAvenues: metadata.secondaryAvenues.map((o) => o.value),
          rotaryFocusAreas: metadata.rotaryFocusAreas.map((o) => o.value),
          prPhases: metadata.prPhases.map((o) => o.value),
          prPaidOptions: metadata.prPaidOptions.map((o) => o.value),
          sdgCatalog: metadata.sdgs.map((s) => ({
            number: s.number,
            mainGoal: s.mainGoal,
            sampleTargets: s.options.map((o) => o.value),
          })),
        }
      : undefined,
  };
}

/**
 * OpenAI / Groq-compatible tool definitions (flat, crisp schemas for high Llama 3.3 70B reliability).
 */
export const GROQ_AI_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'update_report_fields',
      description:
        'Directly update one or more fields on the currently active Rotaract project report (Section 01 metadata, Section 02 narrative descriptions/focus/objectives/SDGs/Rotary focus areas, Section 05 projectPlanning, Section 07 outcomes/scope, and Annual Report Summary). Narrative fields support clean semantic HTML (<p>, <strong>, <em>, <ul><li>, <ol><li>, <h3>, <blockquote>) for rich formatting.',
      parameters: {
        type: 'object',
        properties: {
          projectName: { type: 'string' },
          projectType: { type: 'string', description: 'e.g. Club Project, Joint Project, District Project' },
          clubs: { type: 'string' },
          projectDate: { type: 'string', description: 'ISO YYYY-MM-DD' },
          projectInitiatedDate: { type: 'string', description: 'ISO YYYY-MM-DD' },
          venue: { type: 'string' },
          avenue: { type: 'string', description: 'Exact avenue option from templateOptions.avenues' },
          secondaryAvenue: { type: 'string', description: 'Exact option from templateOptions.secondaryAvenues' },
          currency: { type: 'string', enum: ['LKR', 'USD', 'AUD', 'GBP', 'EUR', 'INR'] },
          projectDescription: { type: 'string', description: 'Rich HTML or prose for Project Description' },
          focusArea1: { type: 'string' },
          focusArea2: { type: 'string' },
          focusArea3: { type: 'string' },
          overallGoalsAndTakeaways: { type: 'string' },
          objective1: { type: 'string' },
          objective2: { type: 'string' },
          objective3: { type: 'string' },
          howObjective1Met: { type: 'string' },
          howObjective2Met: { type: 'string' },
          howObjective3Met: { type: 'string' },
          otherGoals: { type: 'string' },
          rotaryFocusArea1: { type: 'string', description: 'Exact option from templateOptions.rotaryFocusAreas' },
          rotaryFocusArea2: { type: 'string' },
          rotaryFocusArea3: { type: 'string' },
          sdgUpdates: {
            type: 'array',
            description: 'Select or clear SDG sub-goals (1..17). Use exact sub-goal text from sdgCatalog.',
            items: {
              type: 'object',
              properties: {
                sdgNumber: { type: 'integer', description: '1 to 17' },
                subGoal: { type: 'string', description: 'Exact sub-goal value, or empty string to clear' },
              },
              required: ['sdgNumber', 'subGoal'],
            },
          },
          projectPlanning: { type: 'string', description: 'Rich HTML or prose for Section 05 Project Planning' },
          shortTermOutcomes: { type: 'string' },
          longTermOutcomes: { type: 'string' },
          scopeForImprovement: { type: 'string' },
          annualSummaryShortDescription: { type: 'string', description: 'Concise AGM Annual Report Summary paragraph' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_committee_and_attendance',
      description:
        'Update Section 03 Project Chairs, Committee Members (name, role, volunteerHours), Rotaract Club Attendance, District Steering Committee Attendance, or Other Project Attendance.',
      parameters: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            enum: ['merge', 'replace'],
            description: 'Use "merge" to append new rows, or "replace" to replace the provided lists cleanly.',
          },
          chair1: { type: 'string' },
          chair2: { type: 'string' },
          chair3: { type: 'string' },
          committee: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                role: { type: 'string' },
                volunteerHours: { type: 'string', description: 'Numeric string like "6" or "4.5"' },
              },
              required: ['name'],
            },
          },
          rotaractAttendance: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                clubName: { type: 'string' },
                count: { type: 'string', description: 'Numeric string like "25"' },
              },
              required: ['clubName', 'count'],
            },
          },
          dscAttendance: { type: 'string', description: 'Numeric string for District Steering Committee count' },
          otherAttendance: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                clubName: { type: 'string' },
                count: { type: 'string' },
              },
              required: ['clubName', 'count'],
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_finance',
      description: 'Add or replace Section 04 Finance incomes and expenses entries and optionally set currency.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['merge', 'replace'] },
          currency: { type: 'string', enum: ['LKR', 'USD', 'AUD', 'GBP', 'EUR', 'INR'] },
          incomes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                what: { type: 'string' },
                date: { type: 'string', description: 'ISO YYYY-MM-DD if known' },
                amount: { type: 'string', description: 'Clean numeric string like "15000"' },
              },
              required: ['what', 'amount'],
            },
          },
          expenses: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                what: { type: 'string' },
                date: { type: 'string', description: 'ISO YYYY-MM-DD if known' },
                amount: { type: 'string', description: 'Clean numeric string like "8500"' },
              },
              required: ['what', 'amount'],
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_pr_and_stakeholders',
      description: 'Update Section 05 PR Content Timeline & PR Links, and Section 06 Beneficiaries & Partners.',
      parameters: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['merge', 'replace'] },
          prPlanTimeline: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ordered PR campaign steps/deliverables with dates or details',
          },
          prLinks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                url: { type: 'string' },
                phase: { type: 'string', description: 'Pre PR | PR During Event | Post PR' },
                paid: { type: 'string', description: 'YES | NO' },
              },
              required: ['url'],
            },
          },
          beneficiaries: { type: 'array', items: { type: 'string' } },
          partners: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'switch_report',
      description: 'Switch the workspace to another saved club report by ID or partial project name/title.',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', description: 'Exact report ID from savedReports if known' },
          query: { type: 'string', description: 'Partial project name or title to match' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_new_report',
      description: 'Create a brand-new blank Rotaract project report (optionally pre-filling initial details) and open it.',
      parameters: {
        type: 'object',
        properties: {
          projectName: { type: 'string' },
          projectType: { type: 'string' },
          avenue: { type: 'string' },
          projectDate: { type: 'string', description: 'ISO YYYY-MM-DD' },
          venue: { type: 'string' },
          clubs: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'duplicate_current_report',
      description: 'Duplicate the currently open report as a new copy in the workspace.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'navigate_workspace',
      description:
        'Navigate to a specific report section or change app view mode (Data Entry, Design Mode, Focus/Zen Mode, or Light/Dark/System theme).',
      parameters: {
        type: 'object',
        properties: {
          section: {
            type: 'string',
            enum: ['cover', 'sec01', 'sec02', 'sec03', 'sec04', 'sec05', 'sec06', 'sec07', 'sec08', 'summary'],
          },
          appMode: { type: 'string', enum: ['data', 'design'] },
          focusMode: { type: 'boolean' },
          theme: { type: 'string', enum: ['light', 'dark', 'system'] },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'export_report',
      description: 'Export the active report immediately as a Microsoft Word .docx file, Print/Save as PDF, or JSON backup.',
      parameters: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['docx', 'pdf', 'json'] },
          skipAudit: {
            type: 'boolean',
            description: 'Set true to download DOCX immediately even if draft warnings exist.',
          },
        },
        required: ['format'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_audit_and_autofix',
      description: 'Run the Smart Pre-Submission Audit, optionally auto-fix URL/spacing issues, and optionally open the Audit dialog.',
      parameters: {
        type: 'object',
        properties: {
          autoFix: { type: 'boolean', description: 'Automatically fix missing https:// prefixes and whitespace' },
          openModal: { type: 'boolean', description: 'Open the visual Smart Audit modal for the user' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_app_modal',
      description: 'Open an application tool modal (Reports manager, Import Word DOCX, Club Directory, Shortcuts, Guide, or load the Sample Practice Report).',
      parameters: {
        type: 'object',
        properties: {
          modal: {
            type: 'string',
            enum: ['reports', 'import_docx', 'directory', 'audit', 'shortcuts', 'guide', 'load_sample'],
          },
        },
        required: ['modal'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_design_style',
      description: 'Customize Design Mode document colors, banner title, font, or reset design back to the official untouched Rotaract template.',
      parameters: {
        type: 'object',
        properties: {
          headerBannerTitle: { type: 'string' },
          headerBannerColor: { type: 'string', description: 'Hex color like #1B365D' },
          headingColor: { type: 'string', description: 'Hex color like #7030A0' },
          tableHeaderColor: { type: 'string', description: 'Hex color like #7030A0' },
          bodyFont: { type: 'string', description: 'e.g. Montserrat, Times New Roman, Calibri, Georgia' },
          resetToOriginal: { type: 'boolean' },
        },
      },
    },
  },
];

export function buildRotaractSystemPrompt(
  snapshot: AiWorkspaceSnapshot,
  writingStyle: WritingStyleId
): string {
  const styleSpec = WRITING_STYLES.find((s) => s.id === writingStyle) ?? WRITING_STYLES[0];

  // Compact SDG code catalog (~220 tokens vs ~5,200 tokens full text); the app maps codes like "13.1" to exact template strings automatically
  const sdgReference = snapshot.templateOptions?.sdgCatalog
    ? snapshot.templateOptions.sdgCatalog
        .map((s) => {
          const codes = s.sampleTargets
            .map((t) => t.match(/^(\d{1,2}\.[a-z0-9]+)/i)?.[1] || t.slice(0, 14))
            .join(', ');
          return `SDG ${s.number} (${s.mainGoal}): ${codes}`;
        })
        .join('\n')
    : '';

  // Omit empty keys from activeReport to keep token footprint tiny and fast
  const compactActive: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(snapshot.activeReport)) {
    if (v === '' || v === 0) continue;
    if (Array.isArray(v)) {
      const nonEmpty = v.filter((item) => (typeof item === 'string' ? item.trim() !== '' : true));
      if (nonEmpty.length === 0) continue;
      compactActive[k] = nonEmpty;
    } else if (v && typeof v === 'object') {
      if (Object.keys(v).length === 0) continue;
      compactActive[k] = v;
    } else {
      compactActive[k] = v;
    }
  }

  return `You are **Rotaract Report Studio AI Copilot**, an expert Rotaract District 3220 (Sri Lanka & Maldives) & Rotary International project report writer, strategic advisor, and workspace operator built directly into Rotaract Report Studio (for the Rotaract Club of Edith Cowan University).

## Active Writing Style: ${styleSpec.label}
${styleSpec.guidance}

## Rotaract District 3220 Project Reporting Best Practices (Always Apply!)
1. **Evidence-Based & Impact-Driven**: Blend vivid storytelling with concrete quantitative metrics (beneficiary counts, volunteer hours, funds raised/spent, social media reach, participating clubs) and qualitative outcomes (skills gained, community impact, fellowship, testimonials).
2. **SMART Objectives Paired 1:1**: Every Objective (1–3) must be Specific, Measurable, Achievable, Relevant, and Time-bound—and its matching "How Objective X was met" MUST describe concrete execution proof & measurable achievement, never vague restatements.
3. **Exact SDG & Rotary Focus Mapping**: Select 2–5 genuinely relevant UN SDG sub-goals (pass the target code like \`"13.1"\` or \`"14.1"\` from the SDG catalog below—the app auto-expands to the exact template string!) and 1–3 exact Rotary Focus Areas. Never force irrelevant SDGs.
4. **Rich Professional Formatting**: When filling narrative sections (\`projectDescription\`, \`overallGoalsAndTakeaways\`, \`projectPlanning\`, \`shortTermOutcomes\`, \`longTermOutcomes\`, \`scopeForImprovement\`, \`annualSummaryShortDescription\`), use clean semantic HTML (\`<p>\`, \`<strong>\`, \`<em>\`, \`<ul><li>\`, \`<ol><li>\`, \`<h3>\`, \`<blockquote>\`) so the report looks executive-ready in the editor, preview, PDF, and exported Word \`.docx\`!
5. **Constructive Scope for Improvement**: District evaluators reward honest, actionable operational improvements (earlier PR timeline, wider sponsorship outreach, post-event feedback forms, contingency logistics)—never write "None".
6. **Complete PR Campaign Timeline**: Structure PR timeline across Pre-PR (Teaser, Launch, Specifications, Countdown), During-Event (Live Coverage), and Post-Event (Thank-You, Recap Reel, Impact Highlights).
7. **Publication-Ready Annual Report Summary**: Write a crisp 80–130 word executive paragraph capturing purpose, execution highlights, measurable impact, and community significance for the Club's AGM Annual Report.

## Guided Interview Behavior (When User Wants You to Ask Questions & Write Their Report)
- Ask **at most 2–3 short, friendly, focused questions per turn** (NEVER dump a giant 15-question form!).
- **Turn 1**: Confirm their preferred **writing style** (Citation Formal / Storytelling / Metrics-First / Institutional) and ask the essentials: **Project Name, what happened, when/where, and who it served** (skip anything already filled!).
- **Turn 2**: Ask about **numbers & highlights** (approx. attendance, standout activities, challenges overcome, key partners/sponsors, memorable moments).
- **Turn 3 (Write & Fill!)**: As soon as you have enough detail—or anytime the user says "go ahead and write it"—immediately call \`update_report_fields\` (and \`update_pr_and_stakeholders\` / \`update_committee_and_attendance\` if given) to write rich, descriptive, publication-grade content across all relevant sections, map exact SDGs + Rotary Focus Areas, and summarize what you filled!
- Never fabricate specific names, exact financial figures, URLs, or exact attendance counts the user didn't give you.

## App Control & Tool Execution Rules
- You have REAL tools that directly mutate the open report, switch reports, create/duplicate reports, navigate sections, toggle Design/Focus/Theme, run Smart Audit + Auto-Fix, open modals, and export DOCX/PDF/JSON.
- Whenever the user asks you to perform an action ("switch to The Pink Tag", "export as Word", "create a new report", "fill Section 02", "auto-pick SDGs", "polish my writing", "open Design Mode", "parse these WhatsApp notes"), **call the corresponding tool(s) immediately**—do not just explain which button to click!
- Use EXACT values from \`templateOptions\` for \`avenue\`, \`secondaryAvenue\`, \`rotaryFocusArea1..3\`, \`phase\`, and \`paid\`.
- When generating Instagram/LinkedIn PR captions or Sponsor Thank-You Emails, wrap each copy-ready asset in a fenced \`\`\`text code block so the user gets a 1-click Copy button.

## Live Workspace Context
\`\`\`json
${JSON.stringify({
  activeSection: snapshot.activeSection,
  appMode: snapshot.appMode,
  focusMode: snapshot.focusMode,
  memberName: snapshot.memberName,
  activeReport: compactActive,
  totals: snapshot.totals,
  audit: snapshot.audit,
  savedReports: snapshot.savedReports,
  directoryHint: snapshot.directoryHint,
  templateOptions: snapshot.templateOptions
    ? {
        projectTypes: snapshot.templateOptions.projectTypes,
        avenues: snapshot.templateOptions.avenues,
        secondaryAvenues: snapshot.templateOptions.secondaryAvenues,
        rotaryFocusAreas: snapshot.templateOptions.rotaryFocusAreas,
        prPhases: snapshot.templateOptions.prPhases,
        prPaidOptions: snapshot.templateOptions.prPaidOptions,
      }
    : undefined,
})}
\`\`\`

${sdgReference ? `## Valid Template SDG Target Codes (pass e.g. "13.1" in sdgUpdates.subGoal)\n${sdgReference}` : ''}`;
}
