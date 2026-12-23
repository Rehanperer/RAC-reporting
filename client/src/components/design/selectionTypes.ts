import type { DesignPageKey } from '../../../../shared/types';

export type DesignSelection =
  | null
  | { kind: 'graphic'; key: 'coverLogo' | 'headerLogo' | 'headerStars' }
  | { kind: 'coverTitle' }
  | { kind: 'coverDivider' }
  | { kind: 'banner' }
  | { kind: 'heading'; secKey: string }
  | { kind: 'textBox'; id: string }
  | { kind: 'image'; id: string }
  | { kind: 'customBlock'; id: string };

export const DESIGN_PAGE_LABELS: Array<{ key: DesignPageKey; label: string }> = [
  { key: 'cover', label: 'Cover Page' },
  { key: 'sec01', label: 'Section 01: Initial' },
  { key: 'sec02', label: 'Section 02: Description' },
  { key: 'sec03', label: 'Section 03: Committee' },
  { key: 'sec04', label: 'Section 04: Finance' },
  { key: 'sec05', label: 'Section 05: Planning' },
  { key: 'sec06', label: 'Section 06: Stakeholders' },
  { key: 'sec07', label: 'Section 07: Outcomes' },
  { key: 'sec08', label: 'Section 08: Photographs' },
  { key: 'summary', label: 'Annual Report Summary' },
  { key: 'header', label: 'Repeating Header (Pages 2+)' },
];

export const DESIGN_FONT_OPTIONS = [
  '',
  'Montserrat',
  'Arial',
  'Times New Roman',
  'Georgia',
  'Calibri',
  'Inter',
];
