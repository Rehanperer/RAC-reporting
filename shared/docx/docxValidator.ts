import JSZip from 'jszip';
import { DOMParser, type Document as XmlDocument } from '@xmldom/xmldom';
import { W_NS } from './xmlUtils.js';

export interface DocxValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  stats: {
    xmlFilesChecked: number;
    sdtCount: number;
    uniqueSdtIds: number;
    tableCount: number;
    floatingTableCount: number;
    narrativeFixedTextBoxCount: number;
    mediaFilesCount: number;
    drawingCount: number;
  };
}

/**
 * Validates a generated DOCX buffer for structural OOXML integrity:
 * - Valid ZIP with required parts
 * - Every XML and .rels file parses without fatal errors
 * - Every rId referenced in document.xml and header1.xml exists in its .rels file and target file exists in ZIP
 * - Every media extension is registered in [Content_Types].xml
 * - All w:sdt w:id values are unique
 * - Checks for remaining floating tables (w:tblpPr) and fixed narrative text boxes
 */
export async function validateDocxBuffer(buffer: Uint8Array | ArrayBuffer): Promise<DocxValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  let xmlFilesChecked = 0;

  const zip = await JSZip.loadAsync(buffer);
  const required = ['[Content_Types].xml', 'word/document.xml', 'word/_rels/document.xml.rels'];
  for (const req of required) {
    if (!zip.file(req)) {
      errors.push(`Missing required OOXML part: ${req}`);
    }
  }

  const parseStrict = (xml: string, label: string): XmlDocument | null => {
    const parseErrors: string[] = [];
    const parser = new DOMParser({
      onError: (level: string, msg: string) => {
        if (level !== 'warning') {
          parseErrors.push(`[${level}] ${msg}`);
        }
      },
    });
    const doc = parser.parseFromString(xml, 'text/xml');
    if (parseErrors.length > 0) {
      errors.push(`XML parse error in ${label}: ${parseErrors.join('; ')}`);
      return null;
    }
    return doc;
  };

  // Parse all XML and .rels files
  const allFileNames = Object.keys(zip.files);
  for (const name of allFileNames) {
    if (name.endsWith('.xml') || name.endsWith('.rels')) {
      const content = await zip.file(name)!.async('string');
      // Check for illegal XML 1.0 control chars in raw text
      if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(content)) {
        errors.push(`Illegal XML 1.0 control character found in ${name}`);
      }
      parseStrict(content, name);
      xmlFilesChecked++;
    }
  }

  // Check Content_Types extensions for all media files
  const contentTypesXml = await zip.file('[Content_Types].xml')?.async('string');
  const registeredExts = new Set<string>();
  const registeredOverrides = new Set<string>();
  if (contentTypesXml) {
    const ctDoc = parseStrict(contentTypesXml, '[Content_Types].xml');
    if (ctDoc) {
      const defaults = ctDoc.getElementsByTagName('Default');
      for (let i = 0; i < defaults.length; i++) {
        const ext = defaults[i].getAttribute('Extension')?.toLowerCase();
        if (ext) registeredExts.add(ext);
      }
      const overrides = ctDoc.getElementsByTagName('Override');
      for (let i = 0; i < overrides.length; i++) {
        const pn = overrides[i].getAttribute('PartName')?.toLowerCase();
        if (pn) registeredOverrides.add(pn);
      }
    }
  }

  const mediaFiles = allFileNames.filter((n) => n.startsWith('word/media/') && !n.endsWith('/'));
  for (const mf of mediaFiles) {
    const ext = mf.split('.').pop()?.toLowerCase() || '';
    const partName = `/${mf}`.toLowerCase();
    if (ext && !registeredExts.has(ext) && !registeredOverrides.has(partName)) {
      errors.push(`Media extension ".${ext}" (${mf}) is not registered in [Content_Types].xml`);
    }
  }

  // Check document.xml.rels and header1.xml.rels integrity
  const checkRels = async (partPath: string, relsPath: string) => {
    const relsFile = zip.file(relsPath);
    const partFile = zip.file(partPath);
    if (!relsFile || !partFile) return;
    const relsDoc = parseStrict(await relsFile.async('string'), relsPath);
    const partXml = await partFile.async('string');
    if (!relsDoc) return;

    const relMap = new Map<string, { target: string; mode: string }>();
    const relEls = relsDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relEls.length; i++) {
      const id = relEls[i].getAttribute('Id') || '';
      const target = relEls[i].getAttribute('Target') || '';
      const mode = relEls[i].getAttribute('TargetMode') || '';
      if (relMap.has(id)) {
        errors.push(`Duplicate relationship Id "${id}" in ${relsPath}`);
      }
      relMap.set(id, { target, mode });
      if (mode !== 'External' && target && !target.startsWith('..')) {
        const fullTarget = `word/${target.replace(/^\/+/, '')}`;
        if (!zip.file(fullTarget)) {
          errors.push(`Broken relationship target in ${relsPath}: ${id} -> ${fullTarget} does not exist in ZIP`);
        }
      }
    }

    // Verify all r:embed and r:id references exist in relMap
    const ridMatches = partXml.matchAll(/r:(?:embed|id)="([^"]+)"/g);
    for (const m of ridMatches) {
      const rid = m[1];
      if (!relMap.has(rid)) {
        errors.push(`Dangling relationship reference "${rid}" in ${partPath} (missing from ${relsPath})`);
      }
    }
  };

  await checkRels('word/document.xml', 'word/_rels/document.xml.rels');
  await checkRels('word/header1.xml', 'word/_rels/header1.xml.rels');

  // Inspect document.xml structure
  let sdtCount = 0;
  const sdtIds = new Set<string>();
  let tableCount = 0;
  let floatingTableCount = 0;
  let narrativeFixedTextBoxCount = 0;
  let drawingCount = 0;

  const docXml = await zip.file('word/document.xml')?.async('string');
  if (docXml) {
    const doc = parseStrict(docXml, 'word/document.xml');
    if (doc) {
      const sdts = doc.getElementsByTagNameNS(W_NS, 'sdt');
      sdtCount = sdts.length;
      for (let i = 0; i < sdts.length; i++) {
        const idEl = sdts[i].getElementsByTagNameNS(W_NS, 'id')[0];
        const val = idEl?.getAttributeNS(W_NS, 'val') || idEl?.getAttribute('w:val') || '';
        if (val) {
          if (sdtIds.has(val)) {
            errors.push(`Duplicate w:sdt w:id="${val}" in word/document.xml`);
          }
          sdtIds.add(val);
        }
      }

      const tables = doc.getElementsByTagNameNS(W_NS, 'tbl');
      tableCount = tables.length;
      for (let i = 0; i < tables.length; i++) {
        const tblpPr = tables[i].getElementsByTagNameNS(W_NS, 'tblpPr');
        if (tblpPr.length > 0) floatingTableCount++;
      }

      const txbxs = doc.getElementsByTagName('wps:txbx');
      narrativeFixedTextBoxCount = txbxs.length;

      drawingCount = doc.getElementsByTagNameNS(W_NS, 'drawing').length;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      xmlFilesChecked,
      sdtCount,
      uniqueSdtIds: sdtIds.size,
      tableCount,
      floatingTableCount,
      narrativeFixedTextBoxCount,
      mediaFilesCount: mediaFiles.length,
      drawingCount,
    },
  };
}
