import JSZip from 'jszip';
import type { Element } from '@xmldom/xmldom';
import type { DropdownOption, SdgMetadata, TemplateMetadata } from '../types.js';
import { W_NS, getDirectChildren, getElementText, parseXml } from './xmlUtils.js';

function extractDropdownOptions(sdt: Element): DropdownOption[] {
  const ddList = sdt.getElementsByTagNameNS(W_NS, 'dropDownList')[0];
  if (!ddList) return [];
  const items = ddList.getElementsByTagNameNS(W_NS, 'listItem');
  const options: DropdownOption[] = [];
  for (let i = 0; i < items.length; i++) {
    const li = items[i];
    const displayText = li.getAttributeNS(W_NS, 'displayText') || li.getAttribute('w:displayText') || '';
    const value = li.getAttributeNS(W_NS, 'value') || li.getAttribute('w:value') || displayText;
    const normalized = (displayText || value).trim();
    if (!normalized) continue;
    if (/^choose an item\.?$/i.test(normalized)) continue;
    if (!displayText && /^choose an item\.?$/i.test(value.trim())) continue;
    options.push({ displayText: displayText || value, value });
  }
  return options;
}

function getSdtId(sdt: Element): string {
  const idEl = sdt.getElementsByTagNameNS(W_NS, 'id')[0];
  return idEl?.getAttributeNS(W_NS, 'val') || idEl?.getAttribute('w:val') || '';
}

export async function parseTemplateMetadataFromBytes(
  templateBytes: Uint8Array | ArrayBuffer,
  capabilities: { libreOfficeAvailable: boolean; pdftoppmAvailable: boolean } = {
    libreOfficeAvailable: false,
    pdftoppmAvailable: false,
  }
): Promise<TemplateMetadata> {
  const zip = await JSZip.loadAsync(templateBytes);

  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) throw new Error('word/document.xml missing in template');
  const doc = parseXml(docXml);
  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];

  const allSdts = Array.from(doc.getElementsByTagNameNS(W_NS, 'sdt'));
  const tables = getDirectChildren(body, 'tbl');

  // TBL #01 (index 0): Section 01 Initial -> SDT #02 (Project Type), #03 (Avenue), #04 (Secondary Avenue)
  const tbl1Sdts = Array.from(tables[0].getElementsByTagNameNS(W_NS, 'sdt'));
  const projectTypes = extractDropdownOptions(tbl1Sdts[0]);
  const avenues = extractDropdownOptions(tbl1Sdts[1]);
  const secondaryAvenues = extractDropdownOptions(tbl1Sdts[2]);

  // TBL #02 (index 1): SDG 1..17
  const sdgRows = getDirectChildren(tables[1], 'tr').slice(1);
  const sdgs: SdgMetadata[] = sdgRows.map((row, idx) => {
    const tcs = getDirectChildren(row, 'tc');
    const label = tcs[0] ? getElementText(tcs[0]).trim() : `SDG ${idx + 1}`;
    const mainGoal = tcs[1] ? getElementText(tcs[1]).trim() : '';
    const sdt = row.getElementsByTagNameNS(W_NS, 'sdt')[0];
    return {
      number: idx + 1,
      label,
      mainGoal,
      sdtId: sdt ? getSdtId(sdt) : '',
      options: sdt ? extractDropdownOptions(sdt) : [],
    };
  });

  // TBL #03 (index 2): Rotary Focus Areas
  const rotarySdts = Array.from(tables[2].getElementsByTagNameNS(W_NS, 'sdt'));
  const rotaryFocusAreas = rotarySdts[0] ? extractDropdownOptions(rotarySdts[0]) : [];

  // TBL #12 (index 11): PR Links -> first row has Phase SDT and Paid SDT
  const prSdts = Array.from(tables[11].getElementsByTagNameNS(W_NS, 'sdt'));
  const prPhases = prSdts[0] ? extractDropdownOptions(prSdts[0]) : [];
  const prPaidOptions = prSdts[1] ? extractDropdownOptions(prSdts[1]) : [];

  // Extract media as base64 data URLs for live preview & Design Mode
  const img3 = await zip.file('word/media/image3.png')?.async('base64');
  const img2Svg = await zip.file('word/media/image2.svg')?.async('base64');
  const img1Png = await zip.file('word/media/image1.png')?.async('base64');

  const coverLogoDataUrl = img3 ? `data:image/png;base64,${img3}` : '';
  const headerStarsDataUrl = img2Svg
    ? `data:image/svg+xml;base64,${img2Svg}`
    : img1Png
      ? `data:image/png;base64,${img1Png}`
      : '';

  if (allSdts.length < 30) {
    throw new Error(`Unexpected template SDT count: ${allSdts.length}`);
  }

  return {
    projectTypes,
    avenues,
    secondaryAvenues,
    sdgs,
    rotaryFocusAreas,
    prPhases,
    prPaidOptions,
    media: {
      coverLogoDataUrl,
      headerStarsDataUrl,
      headerLogoDataUrl: coverLogoDataUrl,
    },
    capabilities,
  };
}
