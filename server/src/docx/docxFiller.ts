import fs from 'node:fs';
import type { ReportData } from '../../../shared/types.js';
import { generateFilledDocxFromBytes } from '../../../shared/docx/docxFillerCore.js';
import { resolveTemplatePath } from './templateParser.js';

/**
 * Generates a filled DOCX Buffer by mutating a fresh copy of assets/Project_Report_Template.docx.
 */
export async function generateFilledDocx(report: ReportData): Promise<Buffer> {
  const templatePath = resolveTemplatePath();
  const templateBuf = fs.readFileSync(templatePath);
  const outBytes = await generateFilledDocxFromBytes(templateBuf, report);
  return Buffer.from(outBytes);
}
