import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createEmptyReport } from '../../../shared/types.js';
import {
  hasRichContent,
  parseRichTextToBlocks,
  richTextToPlainText,
  richTextToSafeHtml,
  smartPlainTextToHtml,
} from '../../../shared/richText.js';
import { countWords, runPreSubmissionAudit } from '../../../shared/audit.js';
import { generateFilledDocx } from '../docx/docxFiller.js';
import { validateDocxBuffer } from '../docx/docxValidator.js';
import { importReportFromDocxBytes } from '../../../shared/docx/docxImporterCore.js';
import { getTemplateMetadata } from '../docx/templateParser.js';

describe('Rich Text Formatting, Smart Paste & OOXML Export/Import', () => {
  it('1. Sanitizes malicious HTML/XSS while keeping bold, italic, underline, colors, lists & safe links', () => {
    const dirty =
      '<p>Hello <strong>Bold</strong> <em>Italic</em> <u>Under</u> <s>Strike</s> ' +
      '<span style="color:#7030A0;background-color:#FEF08A">Accent</span> ' +
      '<a href="https://rotaract.org">Rotaract</a> ' +
      '<a href="javascript:alert(1)">BadLink</a>' +
      '<script>alert("xss")</script><img src=x onerror=alert(1)></p>' +
      '<ul><li>Bullet A</li><li><strong>Bold Bullet B</strong></li></ul>' +
      '<ol><li>Step One</li><li>Step Two</li></ol>';

    const safe = richTextToSafeHtml(dirty);
    expect(safe).not.toContain('<script');
    expect(safe).not.toContain('onerror');
    expect(safe).not.toContain('javascript:');
    expect(safe).toContain('<strong>Bold</strong>');
    expect(safe).toContain('<em>Italic</em>');
    expect(safe).toContain('<u>Under</u>');
    expect(safe).toContain('<s>Strike</s>');
    expect(safe).toContain('color:#7030A0');
    expect(safe).toContain('background-color:#FEF08A');
    expect(safe).toContain('href="https://rotaract.org"');
    expect(safe).toContain('<ul><li>Bullet A</li><li><strong>Bold Bullet B</strong></li></ul>');
    expect(safe).toContain('<ol><li>Step One</li><li>Step Two</li></ol>');
  });

  it('2. Guards against Google Docs <b style="font-weight:normal"> wrapper and parses Markdown smart paste', () => {
    const gdocsHtml = '<b style="font-weight:normal" id="docs-internal-guid-123"><p>Regular <span style="font-weight:700">Truly Bold</span> text</p></b>';
    const blocks = parseRichTextToBlocks(gdocsHtml);
    expect(blocks.length).toBe(1);
    expect(blocks[0].runs[0]).toEqual({ text: 'Regular ' });
    expect(blocks[0].runs[1]).toEqual({ text: 'Truly Bold', bold: true });
    expect(blocks[0].runs[2]).toEqual({ text: ' text' });

    const mdPaste = '## Key Highlights\n**Strong start** with *great* energy\n- First bullet\n- Second bullet\n1. Phase one\n2. Phase two';
    const mdHtml = smartPlainTextToHtml(mdPaste);
    expect(mdHtml).toContain('<h3>Key Highlights</h3>');
    expect(mdHtml).toContain('<strong>Strong start</strong>');
    expect(mdHtml).toContain('<em>great</em>');
    expect(mdHtml).toContain('<ul><li>First bullet</li><li>Second bullet</li></ul>');
    expect(mdHtml).toContain('<ol><li>Phase one</li><li>Phase two</li></ol>');
  });

  it('3. Word count and Pre-Submission Audit ignore HTML tags and detect empty rich HTML cleanly', () => {
    expect(countWords('<p><strong>Two</strong> <em>words</em></p>')).toBe(2);
    expect(countWords('<p><br></p>')).toBe(0);
    expect(hasRichContent('<p><br></p>')).toBe(false);
    expect(hasRichContent('<ul><li>Hello</li></ul>')).toBe(true);
    expect(richTextToPlainText('<ul><li>Alpha</li><li>Beta</li></ul>')).toBe('- Alpha\n- Beta');

    const emptyRich = createEmptyReport('rt-audit', 'Empty Rich');
    emptyRich.projectDescription = '<p><br></p>';
    const audit = runPreSubmissionAudit(emptyRich);
    expect(audit.issues.some((i) => i.field === 'Project Description' && i.severity === 'mandatory')).toBe(true);
  });

  it('4. Exports rich bold, italic, underline, strike, sup/sub, colors, highlights, nested lists & blockquotes to valid OOXML and round-trips cleanly on import', async () => {
    const metadata = await getTemplateMetadata(true);
    const report = createEmptyReport('rt-docx', 'Rich Formatted Report');
    report.projectName = 'Rich Formatting Verification';
    report.projectDescription =
      '<h3>Executive Overview</h3>' +
      '<p>We achieved <strong>100% impact</strong> with <em>enthusiastic</em> <u>volunteers</u> ' +
      '<s>canceled</s> H<sub>2</sub>O and 1<sup>st</sup> place ' +
      '<span style="color:#7030A0;background-color:#FEF08A">highlighted goal</span> 🎉 සිංහල.</p>' +
      '<ul><li>Primary bullet with <strong>bold lead</strong></li><li>Second bullet point</li></ul>' +
      '<ol><li>First numbered step</li><li>Second numbered step</li></ol>' +
      '<blockquote>Service above self in action.</blockquote>' +
      '<p style="text-align:center">Centered closing note</p>';

    const buf = await generateFilledDocx(report);
    const val = await validateDocxBuffer(buf);
    expect(val.errors).toEqual([]);
    expect(val.valid).toBe(true);

    const zip = await JSZip.loadAsync(buf);
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('<w:b/>');
    expect(docXml).toContain('<w:i/>');
    expect(docXml).toContain('w:val="single"');
    expect(docXml).toContain('<w:strike/>');
    expect(docXml).toContain('w:val="subscript"');
    expect(docXml).toContain('w:val="superscript"');
    expect(docXml).toContain('w:val="7030A0"');
    expect(docXml).toContain('w:fill="FEF08A"');
    expect(docXml).toContain('w:val="center"');
    expect(docXml).toContain('Noto Sans Sinhala');
    expect(docXml).toContain('Segoe UI Emoji');

    // Re-import the generated DOCX and verify rich formatting stays intact!
    const { report: reimported } = await importReportFromDocxBytes(
      buf,
      'Rich_Report.docx',
      'rt-reimp',
      metadata
    );
    expect(reimported.projectDescription).toContain('<strong>100% impact</strong>');
    expect(reimported.projectDescription).toContain('<em>enthusiastic</em>');
    expect(reimported.projectDescription).toContain('<u>volunteers</u>');
    expect(reimported.projectDescription).toContain('<s>canceled</s>');
    expect(reimported.projectDescription).toContain('<ul>');
    expect(reimported.projectDescription).toContain('<ol>');
    expect(reimported.projectDescription).toContain('<blockquote>');
    expect(reimported.projectDescription).toContain('color:#7030A0');
    expect(reimported.projectDescription).toContain('background-color:#FEF08A');
    expect(reimported.projectDescription).toContain('text-align:center');
  });
});
