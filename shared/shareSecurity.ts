import type { PublicReportPreview, ReportData } from './types.js';

export const SHARE_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,96}$/;

export function isValidShareToken(token: unknown): token is string {
  return typeof token === 'string' && SHARE_TOKEN_REGEX.test(token);
}

/**
 * Validates that an external link uses only safe protocols (blocks javascript:, data:, vbscript:).
 */
export function sanitizePublicUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 2000);
  if (/^www\./i.test(trimmed)) return `https://${trimmed}`.slice(0, 2000);
  return '';
}

/**
 * Validates that a photo/logo source is either an HTTPS image URL or safe raster data URL.
 */
export function sanitizePublicImageSrc(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

/**
 * Strict server-side allowlist projection from full internal ReportData to a guest-safe PublicReportPreview.
 * - Strips internal IDs, version numbers, author attribution (`updatedBy`), lock governance notes,
 *   and any unsafe URLs.
 * - When `hideFinance` is true, strips all income & expense line items on the server so guests
 *   never receive financial figures even via network inspection.
 */
export function projectReportForPublicPreview(
  report: ReportData,
  hideFinance: boolean
): PublicReportPreview {
  const safePhotos = (report.photos ?? [])
    .map((p) => ({
      ...p,
      dataUrl: sanitizePublicImageSrc(p.dataUrl),
    }))
    .filter((p) => Boolean(p.dataUrl));

  const safePrLinks = (report.prLinks ?? []).map((l) => ({
    ...l,
    url: sanitizePublicUrl(l.url),
  }));

  const safeDesign = report.design
    ? {
        ...report.design,
        coverLogo: {
          ...report.design.coverLogo,
          replacementDataUrl: report.design.coverLogo?.replacementDataUrl
            ? sanitizePublicImageSrc(report.design.coverLogo.replacementDataUrl) || undefined
            : undefined,
        },
        headerLogo: {
          ...report.design.headerLogo,
          replacementDataUrl: report.design.headerLogo?.replacementDataUrl
            ? sanitizePublicImageSrc(report.design.headerLogo.replacementDataUrl) || undefined
            : undefined,
        },
        headerStars: {
          ...report.design.headerStars,
          replacementDataUrl: report.design.headerStars?.replacementDataUrl
            ? sanitizePublicImageSrc(report.design.headerStars.replacementDataUrl) || undefined
            : undefined,
        },
        addedImages: (report.design.addedImages ?? [])
          .map((im) => ({
            ...im,
            dataUrl: sanitizePublicImageSrc(im.dataUrl),
          }))
          .filter((im) => Boolean(im.dataUrl)),
      }
    : report.design;

  return {
    title: report.title || report.projectName || 'Untitled Report',
    projectName: report.projectName || '',
    projectType: report.projectType || '',
    clubs: report.clubs || '',
    projectDate: report.projectDate || '',
    projectInitiatedDate: report.projectInitiatedDate || '',
    venue: report.venue || '',
    avenue: report.avenue || '',
    secondaryAvenue: report.secondaryAvenue || '',
    currency: report.currency || 'LKR',
    hideFinance: Boolean(hideFinance),
    projectDescription: report.projectDescription || '',
    focusArea1: report.focusArea1 || '',
    focusArea2: report.focusArea2 || '',
    focusArea3: report.focusArea3 || '',
    overallGoalsAndTakeaways: report.overallGoalsAndTakeaways || '',
    objective1: report.objective1 || '',
    objective2: report.objective2 || '',
    objective3: report.objective3 || '',
    howObjective1Met: report.howObjective1Met || '',
    howObjective2Met: report.howObjective2Met || '',
    howObjective3Met: report.howObjective3Met || '',
    sdgSelections: report.sdgSelections ? { ...report.sdgSelections } : {},
    rotaryFocusAreas: report.rotaryFocusAreas
      ? [report.rotaryFocusAreas[0] || '', report.rotaryFocusAreas[1] || '', report.rotaryFocusAreas[2] || '']
      : ['', '', ''],
    otherGoals: report.otherGoals || '',
    chairs: report.chairs
      ? [report.chairs[0] || '', report.chairs[1] || '', report.chairs[2] || '']
      : ['', '', ''],
    committee: (report.committee ?? []).map((c) => ({ ...c })),
    rotaractAttendance: (report.rotaractAttendance ?? []).map((a) => ({ ...a })),
    dscAttendance: report.dscAttendance || '',
    otherAttendance: (report.otherAttendance ?? []).map((a) => ({ ...a })),
    incomes: hideFinance ? [] : (report.incomes ?? []).map((i) => ({ ...i })),
    expenses: hideFinance ? [] : (report.expenses ?? []).map((e) => ({ ...e })),
    projectPlanning: report.projectPlanning || '',
    prPlanTimeline: [...(report.prPlanTimeline ?? [])],
    prLinks: safePrLinks,
    beneficiaries: [...(report.beneficiaries ?? [])],
    partners: [...(report.partners ?? [])],
    shortTermOutcomes: report.shortTermOutcomes || '',
    longTermOutcomes: report.longTermOutcomes || '',
    scopeForImprovement: report.scopeForImprovement || '',
    photoLayoutMode: report.photoLayoutMode || 'preset',
    photoPreset: report.photoPreset || 2,
    photos: safePhotos,
    annualSummary: report.annualSummary
      ? { ...report.annualSummary }
      : {
          chairsOverride: null,
          totalParticipantsOverride: null,
          totalVolunteerHoursOverride: null,
          sdgsMetOverride: null,
          shortDescription: '',
          keepInstructions: true,
        },
    design: safeDesign,
    updatedAt: report.updatedAt || new Date().toISOString(),
  };
}
