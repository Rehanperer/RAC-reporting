import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { TemplateMetadata } from '../../../shared/types.js';
import { parseTemplateMetadataFromBytes } from '../../../shared/docx/templateParserCore.js';

export function resolveTemplatePath(): string {
  const candidates = [
    path.resolve(process.cwd(), 'assets/Project_Report_Template.docx'),
    path.resolve(process.cwd(), '../assets/Project_Report_Template.docx'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`Project_Report_Template.docx not found. Checked: ${candidates.join(', ')}`);
}

function commandExists(cmd: string): boolean {
  try {
    execSync(`which ${cmd}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

let cachedMetadata: TemplateMetadata | null = null;

export async function getTemplateMetadata(forceRefresh = false): Promise<TemplateMetadata> {
  if (cachedMetadata && !forceRefresh) return cachedMetadata;
  const templatePath = resolveTemplatePath();
  const buf = fs.readFileSync(templatePath);
  cachedMetadata = await parseTemplateMetadataFromBytes(buf, {
    libreOfficeAvailable: commandExists('soffice') || commandExists('libreoffice'),
    pdftoppmAvailable: commandExists('pdftoppm'),
  });
  return cachedMetadata;
}
