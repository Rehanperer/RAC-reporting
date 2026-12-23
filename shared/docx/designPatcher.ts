import type JSZip from 'jszip';
import type { Document, Element } from '@xmldom/xmldom';
import type {
  DesignAddedImage,
  DesignAddedTextBox,
  DesignConfig,
  DesignGraphicOverride,
  DesignPageKey,
} from '../types.js';
import {
  A_NS,
  EMU_PER_INCH,
  MC_NS,
  TWIPS_PER_INCH,
  V_NS,
  W_NS,
  WP_NS,
  WPS_NS,
  appendScriptAwareRuns,
  createWElement,
  ensureChild,
  getDirectChildren,
  getElementText,
  parseXml,
  sanitizeXmlText,
  serializeXml,
  setOrReplaceChild,
  setRFonts,
} from './xmlUtils.js';
import { createMediaRegistry, type MediaRegistry } from './photoInjector.js';

function applyGraphicOverrideToDrawing(
  drawingEl: Element,
  override: DesignGraphicOverride
): boolean {
  if (!override.visible) {
    return false;
  }

  const anchor = drawingEl.getElementsByTagNameNS(WP_NS, 'anchor')[0];
  const inline = drawingEl.getElementsByTagNameNS(WP_NS, 'inline')[0];
  const container = anchor || inline;
  if (!container) return true;

  if (override.scale && override.scale !== 1) {
    const ext = container.getElementsByTagNameNS(WP_NS, 'extent')[0];
    if (ext) {
      const cx = Number(ext.getAttribute('cx') || '0');
      const cy = Number(ext.getAttribute('cy') || '0');
      if (cx > 0 && cy > 0) {
        const newCx = Math.round(cx * override.scale);
        const newCy = Math.round(cy * override.scale);
        ext.setAttribute('cx', String(newCx));
        ext.setAttribute('cy', String(newCy));
        const aExts = container.getElementsByTagNameNS(A_NS, 'ext');
        for (let i = 0; i < aExts.length; i++) {
          aExts[i].setAttribute('cx', String(newCx));
          aExts[i].setAttribute('cy', String(newCy));
        }
      }
    }
  }

  if (anchor) {
    if (override.offsetXIn) {
      const posH = anchor.getElementsByTagNameNS(WP_NS, 'positionH')[0];
      const off = posH?.getElementsByTagNameNS(WP_NS, 'posOffset')[0];
      if (off) {
        const cur = Number(off.textContent || '0');
        off.textContent = String(cur + Math.round(override.offsetXIn * EMU_PER_INCH));
      }
    }
    if (override.offsetYIn) {
      const posV = anchor.getElementsByTagNameNS(WP_NS, 'positionV')[0];
      const off = posV?.getElementsByTagNameNS(WP_NS, 'posOffset')[0];
      if (off) {
        const cur = Number(off.textContent || '0');
        off.textContent = String(cur + Math.round(override.offsetYIn * EMU_PER_INCH));
      }
    }
    if (override.zOrder === 'front') {
      anchor.setAttribute('behindDoc', '0');
      anchor.setAttribute('relativeHeight', '251700000');
    } else if (override.zOrder === 'back') {
      anchor.setAttribute('behindDoc', '1');
      anchor.setAttribute('relativeHeight', '251650000');
    }
  }

  return true;
}

function escapeXmlChars(s: string): string {
  return sanitizeXmlText(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build a complete mc:AlternateContent text box with BOTH wps:txbx (Choice) AND v:textbox (Fallback)
 * supporting multiline text, font, size, bold, italic, underline, alignment, fill, border, and z-order.
 */
function buildDualTextBoxXml(box: DesignAddedTextBox, docPrId: number): string {
  const cx = Math.round(Math.max(0.5, box.widthIn) * EMU_PER_INCH);
  const cy = Math.round(Math.max(0.3, box.heightIn) * EMU_PER_INCH);
  const posX = Math.round(Math.max(0, box.xIn) * EMU_PER_INCH);
  const posY = Math.round(Math.max(0, box.yIn) * EMU_PER_INCH);
  const szHalfPt = Math.round((box.fontSizePt || 11) * 2);
  const color = (box.colorHex || '#000000').replace(/^#/, '');
  const borderColor = (box.borderColorHex || '#000000').replace(/^#/, '');
  const borderWidthEmu = Math.round((box.borderWidthPt ?? 0.75) * 12700);
  const lnXml =
    borderWidthEmu <= 0 || box.borderColorHex === 'transparent'
      ? '<a:ln><a:noFill/></a:ln>'
      : `<a:ln w="${borderWidthEmu}"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:ln>`;
  const fillXml =
    box.fillColorHex && box.fillColorHex !== 'transparent'
      ? `<a:solidFill><a:srgbClr val="${box.fillColorHex.replace(/^#/, '')}"/></a:solidFill>`
      : '<a:noFill/>';
  const font = (box.fontFamily || 'Montserrat').replace(/["&<>]/g, '');
  const wPt = (Math.max(0.5, box.widthIn) * 72).toFixed(1);
  const hPt = (Math.max(0.3, box.heightIn) * 72).toFixed(1);
  const leftPt = (Math.max(0, box.xIn) * 72).toFixed(1);
  const topPt = (Math.max(0, box.yIn) * 72).toFixed(1);
  const behindDoc = box.zOrder === 'back' ? '1' : '0';
  const relHeight = box.zOrder === 'back' ? '251650100' : '251690000';

  const jcXml = box.align ? `<w:jc w:val="${box.align}"/>` : '';
  const rPrExtra = [
    box.bold ? '<w:b/><w:bCs/>' : '',
    box.italic ? '<w:i/><w:iCs/>' : '',
    box.underline ? '<w:u w:val="single"/>' : '',
  ].join('');

  const lines = sanitizeXmlText(box.text || '').split('\n');
  const innerParagraphs = lines
    .map(
      (line) =>
        `<w:p><w:pPr>${jcXml}</w:pPr><w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:color w:val="${color}"/><w:sz w:val="${szHalfPt}"/><w:szCs w:val="${szHalfPt}"/>${rPrExtra}</w:rPr><w:t xml:space="preserve">${escapeXmlChars(line)}</w:t></w:r></w:p>`
    )
    .join('');

  const vStroke =
    borderWidthEmu <= 0 || box.borderColorHex === 'transparent'
      ? 'stroked="f"'
      : `strokecolor="#${borderColor}" strokeweight="${box.borderWidthPt ?? 0.75}pt"`;
  const vFill =
    box.fillColorHex && box.fillColorHex !== 'transparent'
      ? `fillcolor="#${box.fillColorHex.replace(/^#/, '')}"`
      : 'filled="f"';

  return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:v="urn:schemas-microsoft-com:vml">
    <mc:Choice Requires="wps">
      <w:drawing>
        <wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="${relHeight}" behindDoc="${behindDoc}" locked="0" layoutInCell="1" allowOverlap="1">
          <wp:simplePos x="0" y="0"/>
          <wp:positionH relativeFrom="margin"><wp:posOffset>${posX}</wp:posOffset></wp:positionH>
          <wp:positionV relativeFrom="margin"><wp:posOffset>${posY}</wp:posOffset></wp:positionV>
          <wp:extent cx="${cx}" cy="${cy}"/>
          <wp:effectExtent l="0" t="0" r="0" b="0"/>
          <wp:wrapNone/>
          <wp:docPr id="${docPrId}" name="DesignTextBox_${docPrId}"/>
          <a:graphic>
            <a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
              <wps:wsp>
                <wps:cNvSpPr txBox="1"/>
                <wps:spPr>
                  <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
                  <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
                  ${fillXml}
                  ${lnXml}
                </wps:spPr>
                <wps:txbx><w:txbxContent>${innerParagraphs}</w:txbxContent></wps:txbx>
                <wps:bodyPr lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="t"><a:spAutoFit/></wps:bodyPr>
              </wps:wsp>
            </a:graphicData>
          </a:graphic>
        </wp:anchor>
      </w:drawing>
    </mc:Choice>
    <mc:Fallback>
      <w:pict>
        <v:rect id="DesignTextBox_${docPrId}" style="position:absolute;margin-left:${leftPt}pt;margin-top:${topPt}pt;width:${wPt}pt;height:${hPt}pt;z-index:${relHeight}" ${vStroke} ${vFill}>
          <v:textbox style="mso-fit-shape-to-text:t"><w:txbxContent>${innerParagraphs}</w:txbxContent></v:textbox>
        </v:rect>
      </w:pict>
    </mc:Fallback>
  </mc:AlternateContent>`;
}

function buildAnchoredImageXml(
  img: DesignAddedImage,
  rId: string,
  docPrId: number,
  maxWidthIn: number,
  maxHeightIn: number
): string {
  const clampedW = Math.min(Math.max(0.3, img.widthIn), maxWidthIn);
  const clampedH = Math.min(Math.max(0.3, img.heightIn), maxHeightIn);
  const clampedX = Math.min(Math.max(0, img.xIn), Math.max(0, maxWidthIn - clampedW));
  const clampedY = Math.min(Math.max(0, img.yIn), Math.max(0, maxHeightIn - clampedH));

  const cx = Math.round(clampedW * EMU_PER_INCH);
  const cy = Math.round(clampedH * EMU_PER_INCH);
  const posX = Math.round(clampedX * EMU_PER_INCH);
  const posY = Math.round(clampedY * EMU_PER_INCH);
  const behindDoc = img.zOrder === 'back' ? '1' : '0';
  const relHeight = img.zOrder === 'back' ? '251650200' : '251695000';
  const safeName = (img.fileName || `DesignImage_${docPrId}`).replace(/["&<>]/g, '_');

  return `<w:drawing xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${relHeight}" behindDoc="${behindDoc}" locked="0" layoutInCell="1" allowOverlap="1">
      <wp:simplePos x="0" y="0"/>
      <wp:positionH relativeFrom="margin"><wp:posOffset>${posX}</wp:posOffset></wp:positionH>
      <wp:positionV relativeFrom="margin"><wp:posOffset>${posY}</wp:posOffset></wp:positionV>
      <wp:extent cx="${cx}" cy="${cy}"/>
      <wp:effectExtent l="0" t="0" r="0" b="0"/>
      <wp:wrapNone/>
      <wp:docPr id="${docPrId}" name="${safeName}"/>
      <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic>
            <pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr>
            <pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
            <pic:spPr>
              <a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
            </pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:anchor>
  </w:drawing>`;
}

const SECTION_PREFIX_BY_KEY: Record<Exclude<DesignPageKey, 'cover' | 'header'>, string> = {
  sec01: 'Section 01:',
  sec02: 'Section 02:',
  sec03: 'Section 03:',
  sec04: 'Section 04:',
  sec05: 'Section 05:',
  sec06: 'Section 06:',
  sec07: 'Section 07:',
  sec08: 'Section 08:',
  summary: 'ANNUAL REPORT SUMMARY',
};

function findAnchorParagraphForPage(
  body: Element,
  coverSdt: Element | undefined,
  page: Exclude<DesignPageKey, 'header'>,
  originalAnchorMap: Map<string, Element>
): Element | null {
  if (page === 'cover' && coverSdt) {
    const sdtContent = coverSdt.getElementsByTagNameNS(W_NS, 'sdtContent')[0];
    return sdtContent?.getElementsByTagNameNS(W_NS, 'p')[0] ?? null;
  }
  const existing = originalAnchorMap.get(page);
  if (existing) return existing;
  const paras = getDirectChildren(body, 'p');
  return paras[paras.length - 1] ?? null;
}

/**
 * Applies Design Mode overrides to word/document.xml and word/header1.xml.
 * When design.enabled === false, this function is a complete no-op so the export
 * matches the original template's styling untouched.
 */
export async function applyDesignOverrides(
  zip: JSZip,
  doc: Document,
  design: DesignConfig | undefined,
  nextDocPrId: () => number
): Promise<void> {
  if (!design || !design.enabled) return;

  const body = doc.getElementsByTagNameNS(W_NS, 'body')[0];
  const coverSdt = getDirectChildren(body, 'sdt')[0];

  // Map original section heading paragraphs BEFORE heading text overrides change their text!
  const sectionAnchorMap = new Map<string, Element>();
  const initialBodyParas = getDirectChildren(body, 'p');
  for (const p of initialBodyParas) {
    const txt = getElementText(p).trim();
    for (const [key, prefix] of Object.entries(SECTION_PREFIX_BY_KEY)) {
      if (txt.startsWith(prefix) && !sectionAnchorMap.has(key)) {
        sectionAnchorMap.set(key, p);
      }
    }
  }

  // 1. Page margins & Page borders
  const sectPr = body.getElementsByTagNameNS(W_NS, 'sectPr')[0];
  const pgMar = sectPr?.getElementsByTagNameNS(W_NS, 'pgMar')[0];
  if (pgMar) {
    const clampMar = (v: number) => String(Math.round(Math.min(2.5, Math.max(0.35, v)) * TWIPS_PER_INCH));
    pgMar.setAttributeNS(W_NS, 'w:top', clampMar(design.marginTopIn));
    pgMar.setAttributeNS(W_NS, 'w:bottom', clampMar(design.marginBottomIn));
    pgMar.setAttributeNS(W_NS, 'w:left', clampMar(design.marginLeftIn));
    pgMar.setAttributeNS(W_NS, 'w:right', clampMar(design.marginRightIn));
  }

  const pgBorders = sectPr?.getElementsByTagNameNS(W_NS, 'pgBorders')[0];
  if (pgBorders) {
    const sides = ['top', 'left', 'bottom', 'right'];
    for (const side of sides) {
      const sideEl = pgBorders.getElementsByTagNameNS(W_NS, side)[0];
      if (!sideEl) continue;
      if (design.pageBorderVisible === false) {
        sideEl.setAttributeNS(W_NS, 'w:val', 'none');
      } else if (design.pageBorderColor && design.pageBorderColor.toUpperCase() !== '#000000') {
        sideEl.setAttributeNS(W_NS, 'w:color', design.pageBorderColor.replace(/^#/, '').toUpperCase());
      }
    }
  }

  const contentMaxWIn = Math.max(3.5, 8.5 - (design.marginLeftIn + design.marginRightIn));
  const contentMaxHIn = Math.max(4.0, 11.0 - (design.marginTopIn + design.marginBottomIn));

  // Lazy document media registry (only created if we add/replace images in document.xml)
  let docMediaReg: MediaRegistry | null = null;
  const getDocMediaReg = async () => {
    if (!docMediaReg) {
      docMediaReg = await createMediaRegistry(zip, 'word/_rels/document.xml.rels', 'design_doc_');
    }
    return docMediaReg;
  };

  // 2. Cover logo, Cover Title ("Project Report"), and Cover Divider (AC #01)
  if (coverSdt) {
    const drawings = Array.from(coverSdt.getElementsByTagNameNS(W_NS, 'drawing'));
    if (drawings[0]) {
      const keep = applyGraphicOverrideToDrawing(drawings[0], design.coverLogo);
      if (!keep && drawings[0].parentNode) {
        drawings[0].parentNode.removeChild(drawings[0]);
      } else if (design.coverLogo.replacementDataUrl) {
        const reg = await getDocMediaReg();
        const { rId } = await reg.addImage(design.coverLogo.replacementDataUrl, 'cover_logo');
        const blips = drawings[0].getElementsByTagNameNS(A_NS, 'blip');
        if (blips[0]) {
          blips[0].setAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'r:embed', rId);
        }
      }
    }

    // Cover Title ("Project Report") override
    const coverPs = Array.from(coverSdt.getElementsByTagNameNS(W_NS, 'p'));
    for (const p of coverPs) {
      const runs = getDirectChildren(p, 'r');
      for (const r of runs) {
        const txt = getElementText(r);
        if (txt.includes('Project Report')) {
          if (design.coverTitleText !== undefined && design.coverTitleText !== 'Project Report') {
            const ts = r.getElementsByTagNameNS(W_NS, 't');
            if (ts[0]) ts[0].textContent = sanitizeXmlText(design.coverTitleText);
          }
          const rPr = ensureChild(doc, r, 'rPr', true);
          if (design.coverTitleFont) {
            setRFonts(doc, rPr, design.coverTitleFont, design.coverTitleFont, design.coverTitleFont);
          }
          if (design.coverTitleSizePt && design.coverTitleSizePt !== 72) {
            const halfPt = String(Math.round(design.coverTitleSizePt * 2));
            setOrReplaceChild(doc, rPr, 'sz', { val: halfPt });
            setOrReplaceChild(doc, rPr, 'szCs', { val: halfPt });
          }
          if (design.coverTitleColor && design.coverTitleColor.toUpperCase() !== '#000000') {
            setOrReplaceChild(doc, rPr, 'color', { val: design.coverTitleColor.replace(/^#/, '').toUpperCase() });
          }
        }
      }
    }

    // Cover Divider Line (AC #01)
    const coverAcs = Array.from(coverSdt.getElementsByTagNameNS(MC_NS, 'AlternateContent'));
    if (coverAcs[0]) {
      if (design.coverDividerVisible === false) {
        coverAcs[0].parentNode?.removeChild(coverAcs[0]);
      } else if (design.coverDividerColor && design.coverDividerColor.toUpperCase() !== '#5B9BD5') {
        const hex = design.coverDividerColor.replace(/^#/, '').toUpperCase();
        const lns = coverAcs[0].getElementsByTagNameNS(A_NS, 'ln');
        if (lns[0]) {
          const clrs = lns[0].getElementsByTagNameNS(A_NS, 'srgbClr');
          if (clrs[0]) {
            clrs[0].setAttribute('val', hex);
          } else {
            const fill = parseXml(`<a:solidFill xmlns:a="${A_NS}"><a:srgbClr val="${hex}"/></a:solidFill>`);
            lns[0].appendChild(doc.importNode(fill.documentElement!, true));
          }
        }
        const vLines = coverAcs[0].getElementsByTagNameNS(V_NS, 'line');
        if (vLines[0]) vLines[0].setAttribute('strokecolor', `#${hex}`);
      }
    }
  }

  // 3. Header1.xml overrides (banner title/color in Choice + Fallback, header logo/stars, header added elements)
  const headerXml = await zip.file('word/header1.xml')?.async('string');
  if (headerXml) {
    const hDoc = parseXml(headerXml);
    const headerReg = await createMediaRegistry(zip, 'word/_rels/header1.xml.rels', 'design_hdr_');

    if (design.headerBannerTitle && design.headerBannerTitle !== 'PROJECT REPORT') {
      const safeTitle = sanitizeXmlText(design.headerBannerTitle);
      const updateBannerTxbx = (container: Element) => {
        const ts = container.getElementsByTagNameNS(W_NS, 't');
        for (let i = 0; i < ts.length; i++) {
          if ((ts[i].textContent || '').includes('PROJECT')) {
            ts[i].textContent = safeTitle;
            for (let j = i + 1; j < ts.length; j++) {
              ts[j].textContent = '';
            }
            break;
          }
        }
      };
      const wpsTxbxs = hDoc.getElementsByTagNameNS(WPS_NS, 'txbx');
      for (let i = 0; i < wpsTxbxs.length; i++) updateBannerTxbx(wpsTxbxs[i]);
      const vTxbxs = hDoc.getElementsByTagNameNS(V_NS, 'textbox');
      for (let i = 0; i < vTxbxs.length; i++) updateBannerTxbx(vTxbxs[i]);
    }

    if (design.headerBannerColor && design.headerBannerColor.toUpperCase() !== '#1B365D') {
      const hex = design.headerBannerColor.replace(/^#/, '').toUpperCase();
      const srgbClrs = hDoc.getElementsByTagNameNS(A_NS, 'srgbClr');
      for (let i = 0; i < srgbClrs.length; i++) {
        const val = (srgbClrs[i].getAttribute('val') || '').toUpperCase();
        if (val === '1B365D' || val === '1F3864' || val === '203864') {
          srgbClrs[i].setAttribute('val', hex);
        }
      }
      const rects = hDoc.getElementsByTagNameNS(V_NS, 'rect');
      for (let i = 0; i < rects.length; i++) {
        if (rects[i].getAttribute('fillcolor')) {
          rects[i].setAttribute('fillcolor', `#${hex}`);
        }
      }
    }

    const hDrawings = Array.from(hDoc.getElementsByTagNameNS(W_NS, 'drawing'));
    for (const drw of hDrawings) {
      const blips = drw.getElementsByTagNameNS(A_NS, 'blip');
      if (blips.length === 0) continue;
      const embed = blips[0].getAttribute('r:embed') || '';
      if (embed === 'rId3') {
        const keep = applyGraphicOverrideToDrawing(drw, design.headerLogo);
        if (!keep && drw.parentNode) {
          drw.parentNode.removeChild(drw);
        } else if (design.headerLogo.replacementDataUrl) {
          const { rId } = await headerReg.addImage(design.headerLogo.replacementDataUrl, 'header_logo');
          blips[0].setAttribute('r:embed', rId);
        }
      } else if (embed === 'rId1') {
        const keep = applyGraphicOverrideToDrawing(drw, design.headerStars);
        if (!keep && drw.parentNode) {
          drw.parentNode.removeChild(drw);
        } else if (design.headerStars.replacementDataUrl) {
          const { rId } = await headerReg.addImage(design.headerStars.replacementDataUrl, 'header_stars');
          blips[0].setAttribute('r:embed', rId);
        }
      }
    }

    // Header-targeted added text boxes & images
    const hdrPara = hDoc.getElementsByTagNameNS(W_NS, 'p')[0];
    if (hdrPara) {
      for (const box of (design.addedTextBoxes || []).filter((b) => b.page === 'header')) {
        const acDoc = parseXml(buildDualTextBoxXml(box, nextDocPrId()));
        const r = createWElement(hDoc, 'r');
        r.appendChild(hDoc.importNode(acDoc.documentElement!, true));
        hdrPara.appendChild(r);
      }
      for (const img of (design.addedImages || []).filter((im) => im.page === 'header')) {
        const { rId } = await headerReg.addImage(img.dataUrl, img.fileName);
        const drwDoc = parseXml(buildAnchoredImageXml(img, rId, nextDocPrId(), contentMaxWIn, 1.5));
        const r = createWElement(hDoc, 'r');
        r.appendChild(hDoc.importNode(drwDoc.documentElement!, true));
        hdrPara.appendChild(r);
      }
    }

    headerReg.finalize();
    zip.file('word/header1.xml', serializeXml(hDoc));
  }

  // 4. Section heading text overrides, heading color, size, alignment & heading font
  const headingHex = design.headingColor ? design.headingColor.replace(/^#/, '').toUpperCase() : '';
  for (const [secKey, p] of sectionAnchorMap.entries()) {
    const overrideKey =
      secKey === 'summary'
        ? 'ANNUAL REPORT SUMMARY'
        : `Section 0${secKey.replace('sec0', '')}`;
    const customText = design.headingOverrides[secKey] || design.headingOverrides[overrideKey];
    if (customText) {
      const ts = p.getElementsByTagNameNS(W_NS, 't');
      if (ts.length > 0) {
        ts[0].textContent = sanitizeXmlText(customText);
        for (let i = 1; i < ts.length; i++) ts[i].textContent = '';
      }
    }

    if (design.headingAlign && secKey !== 'summary') {
      const pPr = ensureChild(doc, p, 'pPr', true);
      setOrReplaceChild(doc, pPr, 'jc', { val: design.headingAlign });
    }

    const rPrs = p.getElementsByTagNameNS(W_NS, 'rPr');
    for (let i = 0; i < rPrs.length; i++) {
      if (headingHex && headingHex !== '7030A0') {
        setOrReplaceChild(doc, rPrs[i], 'color', { val: headingHex });
      }
      if (design.headingFont) {
        setRFonts(doc, rPrs[i], design.headingFont, design.headingFont, design.headingFont);
      }
      if (design.headingSizePt && design.headingSizePt !== 16 && secKey !== 'summary') {
        const halfPt = String(Math.round(design.headingSizePt * 2));
        setOrReplaceChild(doc, rPrs[i], 'sz', { val: halfPt });
        setOrReplaceChild(doc, rPrs[i], 'szCs', { val: halfPt });
      }
    }
  }

  // 5. Table header shading color override
  const tblHdrHex = design.tableHeaderColor ? design.tableHeaderColor.replace(/^#/, '').toUpperCase() : '';
  if (tblHdrHex && tblHdrHex !== '7030A0') {
    const shds = body.getElementsByTagNameNS(W_NS, 'shd');
    for (let i = 0; i < shds.length; i++) {
      const fill = (shds[i].getAttributeNS(W_NS, 'fill') || shds[i].getAttribute('w:fill') || '').toUpperCase();
      if (fill === '7030A0' || fill === '8000FF' || fill === '6600CC' || fill === '7000E0') {
        shds[i].setAttributeNS(W_NS, 'w:fill', tblHdrHex);
      }
    }
  }

  // 6. Added custom text boxes on body pages (both Choice + Fallback)
  for (const box of (design.addedTextBoxes || []).filter((b) => b.page !== 'header')) {
    const acDoc = parseXml(buildDualTextBoxXml(box, nextDocPrId()));
    const r = createWElement(doc, 'r');
    r.appendChild(doc.importNode(acDoc.documentElement!, true));
    const anchorP = findAnchorParagraphForPage(body, coverSdt, box.page as Exclude<DesignPageKey, 'header'>, sectionAnchorMap);
    if (anchorP) {
      anchorP.appendChild(r);
    } else {
      const p = createWElement(doc, 'p');
      p.appendChild(r);
      body.insertBefore(p, sectPr || null);
    }
  }

  // 7. Added custom floating images on body pages
  for (const img of (design.addedImages || []).filter((im) => im.page !== 'header')) {
    const reg = await getDocMediaReg();
    const { rId } = await reg.addImage(img.dataUrl, img.fileName);
    const drwDoc = parseXml(buildAnchoredImageXml(img, rId, nextDocPrId(), contentMaxWIn, contentMaxHIn));
    const r = createWElement(doc, 'r');
    r.appendChild(doc.importNode(drwDoc.documentElement!, true));
    const anchorP = findAnchorParagraphForPage(body, coverSdt, img.page as Exclude<DesignPageKey, 'header'>, sectionAnchorMap);
    if (anchorP) {
      anchorP.appendChild(r);
    } else {
      const p = createWElement(doc, 'p');
      p.appendChild(r);
      body.insertBefore(p, sectPr || null);
    }
  }

  // 8. Inline custom paragraph blocks inserted on any section page
  for (const block of design.customBlocks || []) {
    if (!block.text.trim()) continue;
    const p = createWElement(doc, 'p');
    const pPr = createWElement(doc, 'pPr');
    pPr.appendChild(createWElement(doc, 'spacing', { before: '100', after: '100', line: '260', lineRule: 'auto' }));
    if (block.align) pPr.appendChild(createWElement(doc, 'jc', { val: block.align }));
    p.appendChild(pPr);
    appendScriptAwareRuns(doc, p, block.text, {
      fontFamily: block.fontFamily || design.bodyFont || 'Montserrat',
      fontSizeHalfPt: Math.round((block.fontSizePt || 11) * 2),
      bold: block.bold,
      italic: block.italic,
      colorHex: block.colorHex || '#111111',
    });

    const anchorP = findAnchorParagraphForPage(body, coverSdt, block.page, sectionAnchorMap);
    if (anchorP && anchorP.parentNode) {
      anchorP.parentNode.insertBefore(p, anchorP.nextSibling);
    } else {
      body.insertBefore(p, sectPr || null);
    }
  }

  if (docMediaReg) {
    (docMediaReg as MediaRegistry).finalize();
  }
}
