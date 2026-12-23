import type JSZip from 'jszip';
import type { Document, Element, Node } from '@xmldom/xmldom';
import type { PhotoGroup, PhotoItem, PhotoLayoutMode, PhotoPreset } from '../types.js';
import {
  DEFAULT_CONTENT_WIDTH_TWIPS,
  EMU_PER_INCH,
  EMU_PER_TWIP,
  TWIPS_PER_INCH,
  W_NS,
  appendScriptAwareRuns,
  createWElement,
  parseXml,
  serializeXml,
  setKeepNext,
  setPageBreakBefore,
  setRowCantSplit,
} from './xmlUtils.js';

const GROUP_LABELS: Record<PhotoGroup, string> = {
  pre: 'Pre-Event Photographs',
  during: 'During Event Photographs',
  post: 'Post-Event Photographs',
};

const REL_IMAGE_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';

export interface MediaRegistry {
  addImage(dataUrl: string, hintName?: string): Promise<{ rId: string; ext: string; fileName: string }>;
  finalize(): void;
}

export async function createMediaRegistry(
  zip: JSZip,
  relsPath: string,
  mediaPrefix = 'user_photo_'
): Promise<MediaRegistry> {
  const relsXml = await zip.file(relsPath)?.async('string');
  if (!relsXml) throw new Error(`Missing rels file: ${relsPath}`);
  const relsDoc = parseXml(relsXml);
  const relsRoot = relsDoc.documentElement!;

  const ctXml = await zip.file('[Content_Types].xml')?.async('string');
  if (!ctXml) throw new Error('Missing [Content_Types].xml');
  const ctDoc = parseXml(ctXml);
  const ctRoot = ctDoc.documentElement!;

  // Find max existing rId number
  let maxRid = 0;
  const existingRels = relsRoot.getElementsByTagName('Relationship');
  for (let i = 0; i < existingRels.length; i++) {
    const id = existingRels[i].getAttribute('Id') || '';
    const m = id.match(/^rId(\d+)$/);
    if (m) maxRid = Math.max(maxRid, Number(m[1]));
  }

  const registeredExts = new Set<string>();
  const defaults = ctRoot.getElementsByTagName('Default');
  for (let i = 0; i < defaults.length; i++) {
    const ext = defaults[i].getAttribute('Extension')?.toLowerCase();
    if (ext) registeredExts.add(ext);
  }

  const ensureContentType = (ext: string, contentType: string) => {
    const lower = ext.toLowerCase();
    if (registeredExts.has(lower)) return;
    const def = ctDoc.createElementNS(ctRoot.namespaceURI, 'Default');
    def.setAttribute('Extension', lower);
    def.setAttribute('ContentType', contentType);
    ctRoot.appendChild(def);
    registeredExts.add(lower);
  };

  let mediaCounter = 1;
  let dirty = false;

  return {
    async addImage(dataUrl: string, hintName?: string) {
      const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        throw new Error(`Invalid image data URL for ${hintName || 'photo'}`);
      }
      const mime = match[1].toLowerCase();
      const base64 = match[2];

      let ext = 'jpg';
      let contentType = 'image/jpeg';
      if (mime.includes('png')) {
        ext = 'png';
        contentType = 'image/png';
      } else if (mime.includes('webp')) {
        ext = 'webp';
        contentType = 'image/webp';
      } else if (mime.includes('gif')) {
        ext = 'gif';
        contentType = 'image/gif';
      }

      ensureContentType(ext, contentType);

      let fileName = `${mediaPrefix}${mediaCounter}.${ext}`;
      while (zip.file(`word/media/${fileName}`)) {
        mediaCounter++;
        fileName = `${mediaPrefix}${mediaCounter}.${ext}`;
      }
      mediaCounter++;

      zip.file(`word/media/${fileName}`, base64, { base64: true });

      maxRid++;
      const rId = `rId${maxRid}`;
      const rel = relsDoc.createElementNS(relsRoot.namespaceURI, 'Relationship');
      rel.setAttribute('Id', rId);
      rel.setAttribute('Type', REL_IMAGE_TYPE);
      rel.setAttribute('Target', `media/${fileName}`);
      relsRoot.appendChild(rel);
      dirty = true;

      return { rId, ext, fileName };
    },
    finalize() {
      if (!dirty) return;
      zip.file(relsPath, serializeXml(relsDoc));
      zip.file('[Content_Types].xml', serializeXml(ctDoc));
    },
  };
}

function buildInlineDrawingXml(docPrId: number, rId: string, cxEmu: number, cyEmu: number, name: string): string {
  const safeName = name.replace(/["&<>]/g, '_');
  return `<w:drawing xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <wp:inline distT="0" distB="0" distL="0" distR="0">
      <wp:extent cx="${cxEmu}" cy="${cyEmu}"/>
      <wp:effectExtent l="0" t="0" r="0" b="0"/>
      <wp:docPr id="${docPrId}" name="${safeName}"/>
      <wp:cNvGraphicFramePr>
        <a:graphicFrameLocks noChangeAspect="1"/>
      </wp:cNvGraphicFramePr>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic>
            <pic:nvPicPr>
              <pic:cNvPr id="${docPrId}" name="${safeName}"/>
              <pic:cNvPicPr/>
            </pic:nvPicPr>
            <pic:blipFill>
              <a:blip r:embed="${rId}"/>
              <a:stretch><a:fillRect/></a:stretch>
            </pic:blipFill>
            <pic:spPr>
              <a:xfrm>
                <a:off x="0" y="0"/>
                <a:ext cx="${cxEmu}" cy="${cyEmu}"/>
              </a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
            </pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:inline>
  </w:drawing>`;
}

function buildAnchoredDrawingXml(
  docPrId: number,
  rId: string,
  posXEmu: number,
  posYEmu: number,
  cxEmu: number,
  cyEmu: number,
  zIndex: number,
  name: string
): string {
  const safeName = name.replace(/["&<>]/g, '_');
  const relHeight = 251658240 + zIndex * 1000;
  return `<w:drawing xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${relHeight}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
      <wp:simplePos x="0" y="0"/>
      <wp:positionH relativeFrom="margin"><wp:posOffset>${posXEmu}</wp:posOffset></wp:positionH>
      <wp:positionV relativeFrom="margin"><wp:posOffset>${posYEmu}</wp:posOffset></wp:positionV>
      <wp:extent cx="${cxEmu}" cy="${cyEmu}"/>
      <wp:effectExtent l="0" t="0" r="0" b="0"/>
      <wp:wrapNone/>
      <wp:docPr id="${docPrId}" name="${safeName}"/>
      <wp:cNvGraphicFramePr>
        <a:graphicFrameLocks noChangeAspect="1"/>
      </wp:cNvGraphicFramePr>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:pic>
            <pic:nvPicPr>
              <pic:cNvPr id="${docPrId}" name="${safeName}"/>
              <pic:cNvPicPr/>
            </pic:nvPicPr>
            <pic:blipFill>
              <a:blip r:embed="${rId}"/>
              <a:stretch><a:fillRect/></a:stretch>
            </pic:blipFill>
            <pic:spPr>
              <a:xfrm>
                <a:off x="0" y="0"/>
                <a:ext cx="${cxEmu}" cy="${cyEmu}"/>
              </a:xfrm>
              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
            </pic:spPr>
          </pic:pic>
        </a:graphicData>
      </a:graphic>
    </wp:anchor>
  </w:drawing>`;
}

function fitDimensions(
  naturalW: number,
  naturalH: number,
  maxWIn: number,
  maxHIn: number
): { widthIn: number; heightIn: number } {
  const safeW = naturalW > 0 ? naturalW : 1600;
  const safeH = naturalH > 0 ? naturalH : 1200;
  const ratio = safeW / safeH;
  let widthIn = maxWIn;
  let heightIn = widthIn / ratio;
  if (heightIn > maxHIn) {
    heightIn = maxHIn;
    widthIn = heightIn * ratio;
  }
  return { widthIn, heightIn };
}

function getPresetGridSpec(preset: PhotoPreset): { cols: number; maxCellWIn: number; maxImgHIn: number } {
  switch (preset) {
    case 1:
      return { cols: 1, maxCellWIn: 6.2, maxImgHIn: 6.8 };
    case 2:
      return { cols: 1, maxCellWIn: 6.0, maxImgHIn: 3.4 };
    case 4:
      return { cols: 2, maxCellWIn: 3.0, maxImgHIn: 3.0 };
    case 6:
      return { cols: 2, maxCellWIn: 3.0, maxImgHIn: 2.15 };
  }
}

export async function injectPhotosSection(
  doc: Document,
  body: Element,
  insertBeforeNode: Node,
  photos: PhotoItem[],
  layoutMode: PhotoLayoutMode,
  preset: PhotoPreset,
  mediaRegistry: MediaRegistry,
  nextDocPrId: () => number,
  contentWidthTwips = DEFAULT_CONTENT_WIDTH_TWIPS,
  contentHeightIn = 8.6
): Promise<void> {
  if (!photos || photos.length === 0) return;

  const contentWidthIn = contentWidthTwips / TWIPS_PER_INCH;

  if (layoutMode === 'free') {
    // Group photos by freeLayout.pageIndex (defaulting to sequential pages if unset)
    const pages = new Map<number, PhotoItem[]>();
    photos.forEach((photo, idx) => {
      const pageIndex = photo.freeLayout?.pageIndex ?? Math.floor(idx / 2);
      if (!pages.has(pageIndex)) pages.set(pageIndex, []);
      pages.get(pageIndex)!.push(photo);
    });

    const sortedPageIndices = Array.from(pages.keys()).sort((a, b) => a - b);

    for (let pIdx = 0; pIdx < sortedPageIndices.length; pIdx++) {
      const pageItems = pages.get(sortedPageIndices[pIdx])!;
      const pagePara = createWElement(doc, 'p');
      if (pIdx > 0) {
        setPageBreakBefore(doc, pagePara);
      }

      for (const item of pageItems) {
        const fl = item.freeLayout ?? {
          pageIndex: sortedPageIndices[pIdx],
          xIn: 0.25,
          yIn: 0.8 + (pageItems.indexOf(item) % 2) * 3.8,
          widthIn: 5.8,
          heightIn: 3.4,
          zIndex: 1,
        };

        // Clamp strictly inside page margins so a photo can NEVER leave the margins
        const clampedW = Math.min(Math.max(0.5, fl.widthIn), contentWidthIn);
        const clampedH = Math.min(Math.max(0.5, fl.heightIn), contentHeightIn);
        const clampedX = Math.min(Math.max(0, fl.xIn), Math.max(0, contentWidthIn - clampedW));
        const clampedY = Math.min(Math.max(0, fl.yIn), Math.max(0, contentHeightIn - clampedH));

        const { rId } = await mediaRegistry.addImage(item.dataUrl, item.fileName);
        const docPrId = nextDocPrId();
        const drawingDoc = parseXml(
          buildAnchoredDrawingXml(
            docPrId,
            rId,
            Math.round(clampedX * EMU_PER_INCH),
            Math.round(clampedY * EMU_PER_INCH),
            Math.round(clampedW * EMU_PER_INCH),
            Math.round(clampedH * EMU_PER_INCH),
            fl.zIndex ?? 1,
            item.fileName || `photo_${docPrId}`
          )
        );
        const run = createWElement(doc, 'r');
        run.appendChild(doc.importNode(drawingDoc.documentElement!, true));
        pagePara.appendChild(run);
      }

      body.insertBefore(pagePara, insertBeforeNode);

      // Add captions summary line below if any photos on this canvas page have captions
      const captioned = pageItems.filter((it) => it.caption && it.caption.trim());
      if (captioned.length > 0) {
        const capP = createWElement(doc, 'p');
        const pPr = createWElement(doc, 'pPr');
        pPr.appendChild(createWElement(doc, 'spacing', { before: '120', after: '60' }));
        capP.appendChild(pPr);
        const captionLine = captioned.map((it, i) => `${i + 1}. ${it.caption.trim()}`).join('   |   ');
        appendScriptAwareRuns(doc, capP, captionLine, {
          fontFamily: 'Montserrat',
          fontSizeHalfPt: 18,
          italic: true,
          colorHex: '444444',
        });
        body.insertBefore(capP, insertBeforeNode);
      }
    }
    return;
  }

  // Preset mode: group by pre / during / post and build clean borderless grid tables
  const groups: PhotoGroup[] = ['pre', 'during', 'post'];
  const { cols, maxCellWIn, maxImgHIn } = getPresetGridSpec(preset);
  const effectiveMaxCellWIn = Math.min(maxCellWIn, contentWidthIn / cols - 0.15);

  for (const grp of groups) {
    const groupPhotos = photos.filter((p) => p.group === grp);
    if (groupPhotos.length === 0) continue;

    // Group subheading with keepNext so it stays with the first photo row
    const hP = createWElement(doc, 'p');
    const hPPr = createWElement(doc, 'pPr');
    hPPr.appendChild(createWElement(doc, 'spacing', { before: '200', after: '100' }));
    hP.appendChild(hPPr);
    setKeepNext(doc, hP);
    appendScriptAwareRuns(doc, hP, GROUP_LABELS[grp], {
      fontFamily: 'Montserrat',
      fontSizeHalfPt: 24,
      bold: true,
      colorHex: '1B365D',
    });
    body.insertBefore(hP, insertBeforeNode);

    // Build borderless layout table
    const tbl = createWElement(doc, 'tbl');
    const tblPr = createWElement(doc, 'tblPr');
    tblPr.appendChild(createWElement(doc, 'tblW', { w: String(contentWidthTwips), type: 'dxa' }));
    tblPr.appendChild(createWElement(doc, 'jc', { val: 'center' }));
    const tblBorders = createWElement(doc, 'tblBorders');
    for (const side of ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']) {
      tblBorders.appendChild(createWElement(doc, side, { val: 'none', sz: '0', space: '0', color: 'auto' }));
    }
    tblPr.appendChild(tblBorders);
    tbl.appendChild(tblPr);

    const colWidthTwips = Math.floor(contentWidthTwips / cols);
    const tblGrid = createWElement(doc, 'tblGrid');
    for (let c = 0; c < cols; c++) {
      tblGrid.appendChild(createWElement(doc, 'gridCol', { w: String(colWidthTwips) }));
    }
    tbl.appendChild(tblGrid);

    for (let i = 0; i < groupPhotos.length; i += cols) {
      const tr = createWElement(doc, 'tr');
      setRowCantSplit(doc, tr); // Photo rows never split across pages

      for (let c = 0; c < cols; c++) {
        const photo = groupPhotos[i + c];
        const tc = createWElement(doc, 'tc');
        const tcPr = createWElement(doc, 'tcPr');
        tcPr.appendChild(createWElement(doc, 'tcW', { w: String(colWidthTwips), type: 'dxa' }));
        const tcMar = createWElement(doc, 'tcMar');
        tcMar.appendChild(createWElement(doc, 'top', { w: '80', type: 'dxa' }));
        tcMar.appendChild(createWElement(doc, 'bottom', { w: '120', type: 'dxa' }));
        tcMar.appendChild(createWElement(doc, 'left', { w: '80', type: 'dxa' }));
        tcMar.appendChild(createWElement(doc, 'right', { w: '80', type: 'dxa' }));
        tcPr.appendChild(tcMar);
        tc.appendChild(tcPr);

        if (photo) {
          const { rId } = await mediaRegistry.addImage(photo.dataUrl, photo.fileName);
          const docPrId = nextDocPrId();
          const fitted = fitDimensions(
            photo.naturalWidth,
            photo.naturalHeight,
            Math.min(effectiveMaxCellWIn, (colWidthTwips - 200) / TWIPS_PER_INCH),
            maxImgHIn
          );
          const cxEmu = Math.round(fitted.widthIn * EMU_PER_INCH);
          const cyEmu = Math.round(fitted.heightIn * EMU_PER_INCH);

          const imgP = createWElement(doc, 'p');
          const imgPPr = createWElement(doc, 'pPr');
          imgPPr.appendChild(createWElement(doc, 'jc', { val: 'center' }));
          imgPPr.appendChild(createWElement(doc, 'spacing', { before: '40', after: '40' }));
          imgP.appendChild(imgPPr);

          const drawingDoc = parseXml(
            buildInlineDrawingXml(docPrId, rId, cxEmu, cyEmu, photo.fileName || `photo_${docPrId}`)
          );
          const r = createWElement(doc, 'r');
          r.appendChild(doc.importNode(drawingDoc.documentElement!, true));
          imgP.appendChild(r);
          tc.appendChild(imgP);

          if (photo.caption && photo.caption.trim()) {
            const capP = createWElement(doc, 'p');
            const capPPr = createWElement(doc, 'pPr');
            capPPr.appendChild(createWElement(doc, 'jc', { val: 'center' }));
            capPPr.appendChild(createWElement(doc, 'spacing', { before: '20', after: '80' }));
            capP.appendChild(capPPr);
            appendScriptAwareRuns(doc, capP, photo.caption.trim(), {
              fontFamily: 'Montserrat',
              fontSizeHalfPt: 18,
              italic: true,
              colorHex: '444444',
            });
            tc.appendChild(capP);
          }
        } else {
          tc.appendChild(createWElement(doc, 'p'));
        }

        tr.appendChild(tc);
      }

      tbl.appendChild(tr);
    }

    body.insertBefore(tbl, insertBeforeNode);
  }
}

export function emuToTwips(emu: number): number {
  return Math.round(emu / EMU_PER_TWIP);
}
