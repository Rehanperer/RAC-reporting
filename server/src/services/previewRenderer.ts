import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface PreviewRenderResponse {
  engine: 'libreoffice' | 'client-docx-preview';
  pages?: string[]; // data:image/png;base64,... when engine === 'libreoffice'
  docxBase64?: string; // base64 DOCX when engine === 'client-docx-preview'
  disclaimer: string;
}

function findExecutable(names: string[]): string | null {
  for (const name of names) {
    try {
      const p = execSync(`which ${name}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (p) return p;
    } catch {
      // continue
    }
  }
  return null;
}

export async function renderDocxPreview(docxBuffer: Buffer): Promise<PreviewRenderResponse> {
  const soffice = findExecutable(['soffice', 'libreoffice']);
  const pdftoppm = findExecutable(['pdftoppm']);

  if (soffice && pdftoppm) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docx-preview-'));
    try {
      const docxPath = path.join(tmpDir, 'report.docx');
      fs.writeFileSync(docxPath, docxBuffer);

      await execFileAsync(soffice, [
        '--headless',
        '--norestore',
        '--convert-to',
        'pdf',
        '--outdir',
        tmpDir,
        docxPath,
      ], { timeout: 30000 });

      const pdfPath = path.join(tmpDir, 'report.pdf');
      if (fs.existsSync(pdfPath)) {
        const outPrefix = path.join(tmpDir, 'page');
        await execFileAsync(pdftoppm, ['-png', '-r', '130', pdfPath, outPrefix], { timeout: 30000 });

        const files = fs
          .readdirSync(tmpDir)
          .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
          .sort((a, b) => {
            const na = Number(a.match(/page-(\d+)\.png/)?.[1] || '0');
            const nb = Number(b.match(/page-(\d+)\.png/)?.[1] || '0');
            return na - nb;
          });

        const pages = files.map((f) => {
          const pngBuf = fs.readFileSync(path.join(tmpDir, f));
          return `data:image/png;base64,${pngBuf.toString('base64')}`;
        });

        if (pages.length > 0) {
          return {
            engine: 'libreoffice',
            pages,
            disclaimer:
              'Rendered from the generated DOCX via headless LibreOffice. Minor font metric, line-wrap, or SVG/header spacing differences may occur compared to Microsoft Word.',
          };
        }
      }
    } catch (err) {
      console.warn('LibreOffice preview failed, falling back to client docx-preview:', err);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return {
    engine: 'client-docx-preview',
    docxBase64: docxBuffer.toString('base64'),
    disclaimer:
      'Rendered in-browser directly from the generated DOCX (LibreOffice is not installed on this host). Page breaks, floating graphics, SVG headers, and exact Word typography may differ slightly from Microsoft Word.',
  };
}
