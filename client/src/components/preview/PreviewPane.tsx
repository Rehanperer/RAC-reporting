import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ZoomIn,
  ZoomOut,
  RefreshCw,
  Info,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  FileCheck2,
  ExternalLink,
} from 'lucide-react';
import {
  computeReportTotals,
  type PhotoGroup,
  type ReportData,
  type TemplateMetadata,
} from '../../../../shared/types';
import { hasRichContent, richTextToPlainText } from '../../../../shared/richText';
import { exportDocxFile, renderAccuratePreview, type PreviewRenderResponse } from '../../api/client';
import {
  deletePreviewDocxFromCloud,
  isBlobUploadEnabled,
  uploadPreviewDocxToCloud,
} from '../../api/cloud';
import type { SectionId } from '../form/FormSections';
import { RichTextView } from '../ui/RichTextEditor';
import { SlidingSegmented } from '../ui/MotionPrimitives';

interface PreviewPaneProps {
  report: ReportData;
  metadata: TemplateMetadata | null;
  activeSection: SectionId;
  widthPx?: number;
  initialMode?: PreviewMode;
  allowExpand?: boolean;
  allowWordViewer?: boolean;
  toolbarExtra?: React.ReactNode;
}

type PreviewMode = 'live' | 'accurate' | 'word';

const LIVE_PAGE_LABELS: Array<{ section: SectionId; title: string }> = [
  { section: 'cover', title: 'Cover Page' },
  { section: 'sec01', title: '01 · Initial' },
  { section: 'sec02', title: '02 · Description' },
  { section: 'sec03', title: '03 · Committee & Attendance' },
  { section: 'sec04', title: '04 · Finance' },
  { section: 'sec05', title: '05 · Planning & PR' },
  { section: 'sec06', title: '06 · Stakeholders' },
  { section: 'sec07', title: '07 · Outcomes & Scope' },
  { section: 'sec08', title: '08 · Photographs' },
  { section: 'summary', title: 'Annual Report Summary' },
];

const PHOTO_GROUP_TITLES: Record<PhotoGroup, string> = {
  pre: 'Pre-Event Photographs',
  during: 'During Event Photographs',
  post: 'Post-Event Photographs',
};

/**
 * Preview-only preprocessor for `docx-preview`:
 * `docx-preview`'s `parseTableRow` ignores `<w:sdt>` elements wrapping `<w:tc>` cells,
 * which previously dropped the 3rd column (all 17 SDG sub-goals), Rotary Focus Areas,
 * Section 01 dropdowns, and PR Link dropdowns in Accurate DOCX preview.
 * Unwrapping `<w:sdt>` into `<w:sdtContent>` ONLY in this ephemeral preview buffer
 * makes every table cell render completely while leaving exported `.docx` content controls intact.
 */
async function prepareDocxForBrowserPreview(arrayBuf: ArrayBuffer): Promise<ArrayBuffer> {
  try {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(arrayBuf);
    const docFile = zip.file('word/document.xml');
    if (!docFile) return arrayBuf;

    const xmlText = await docFile.async('string');
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) return arrayBuf;

    const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    let guard = 0;
    while (guard++ < 10) {
      const sdts = Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'sdt'));
      if (sdts.length === 0) break;
      for (let i = sdts.length - 1; i >= 0; i--) {
        const sdt = sdts[i];
        const parent = sdt.parentNode;
        if (!parent) continue;
        const sdtContent = Array.from(sdt.childNodes).find(
          (n) => n.nodeType === 1 && (n as Element).localName === 'sdtContent'
        );
        if (sdtContent) {
          while (sdtContent.firstChild) {
            parent.insertBefore(sdtContent.firstChild, sdt);
          }
        }
        parent.removeChild(sdt);
      }
    }

    const serialized = new XMLSerializer().serializeToString(xmlDoc);
    zip.file('word/document.xml', serialized);
    return await zip.generateAsync({ type: 'arraybuffer' });
  } catch {
    return arrayBuf;
  }
}

const PreviewPaneInner: React.FC<PreviewPaneProps> = ({
  report,
  metadata,
  activeSection,
  widthPx,
  initialMode = 'live',
  allowExpand = true,
  allowWordViewer = true,
  toolbarExtra,
}) => {
  const [mode, setMode] = useState<PreviewMode>(initialMode);
  const [zoom, setZoom] = useState<number>(0.68);
  const [autoFit, setAutoFit] = useState<boolean>(true);
  const [accurateData, setAccurateData] = useState<PreviewRenderResponse | null>(null);
  const [loadingAccurate, setLoadingAccurate] = useState(false);
  const [accurateError, setAccurateError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [docxRenderedPages, setDocxRenderedPages] = useState(1);
  const [showInfoTip, setShowInfoTip] = useState(false);
  const [expandedModal, setExpandedModal] = useState(false);

  // Exact Microsoft Word Web Viewer state (temporary auto-purging Vercel Blob)
  const [wordViewerUrl, setWordViewerUrl] = useState<string | null>(null);
  const [wordLoading, setWordLoading] = useState(false);
  const [wordIframeLoaded, setWordIframeLoaded] = useState(false);
  const [wordError, setWordError] = useState<string | null>(null);
  const [wordIsStale, setWordIsStale] = useState(false);
  const wordBlobUrlRef = useRef<string | null>(null);
  const wordRenderedReportRef = useRef<ReportData | null>(null);
  const wordRenderedReportIdRef = useRef<string | null>(null);
  const wordSeqRef = useRef<number>(0);

  const scrollRef = useRef<HTMLDivElement>(null);
  const docxHostRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<number | null>(null);
  const programmaticScrollRef = useRef<number>(0);

  const triggerWordExactRender = useCallback(async (targetReport: ReportData) => {
    const seq = ++wordSeqRef.current;
    setWordLoading(true);
    setWordError(null);
    setWordIframeLoaded(false);

    if (!isBlobUploadEnabled()) {
      setWordLoading(false);
      setWordError('CLOUD_REQUIRED');
      return;
    }

    try {
      const docxBlob = await exportDocxFile(targetReport);
      if (seq !== wordSeqRef.current) return;
      const newBlobUrl = await uploadPreviewDocxToCloud(docxBlob);
      if (seq !== wordSeqRef.current) {
        deletePreviewDocxFromCloud(newBlobUrl);
        return;
      }

      const prevBlobUrl = wordBlobUrlRef.current;
      wordBlobUrlRef.current = newBlobUrl;
      wordRenderedReportRef.current = targetReport;
      wordRenderedReportIdRef.current = targetReport.id;
      setWordIsStale(false);
      setWordViewerUrl(
        `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(newBlobUrl)}&wdEmbedCode=0`
      );

      if (prevBlobUrl && prevBlobUrl !== newBlobUrl) {
        deletePreviewDocxFromCloud(prevBlobUrl);
      }
    } catch (err) {
      if (seq === wordSeqRef.current) {
        setWordError((err as Error).message || 'Could not generate Exact Word Preview.');
      }
    } finally {
      if (seq === wordSeqRef.current) {
        setWordLoading(false);
      }
    }
  }, []);

  // Automatically render when entering Word mode or switching to a different report
  useEffect(() => {
    if (mode !== 'word') return;
    if (!wordRenderedReportRef.current || wordRenderedReportIdRef.current !== report.id) {
      void triggerWordExactRender(report);
    }
  }, [mode, report, triggerWordExactRender]);

  // Mark Word preview stale cleanly when user edits the same report (never spams uploads per keystroke)
  useEffect(() => {
    if (
      wordRenderedReportRef.current &&
      wordRenderedReportIdRef.current === report.id &&
      wordRenderedReportRef.current !== report
    ) {
      setWordIsStale(true);
    }
  }, [report]);

  // Clean up ephemeral preview blob when closing tab or unmounting viewer
  useEffect(() => {
    const cleanup = () => {
      if (wordBlobUrlRef.current) {
        deletePreviewDocxFromCloud(wordBlobUrlRef.current, true);
        wordBlobUrlRef.current = null;
      }
    };
    window.addEventListener('pagehide', cleanup);
    return () => {
      window.removeEventListener('pagehide', cleanup);
      cleanup();
    };
  }, []);

  // Auto-fit preview zoom cleanly to the pane's actual width whenever resized
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !autoFit) return;
    const computeFit = () => {
      const avail = el.clientWidth - 44;
      if (avail <= 80) return;
      const fit = Math.max(0.32, Math.min(1.05, Math.round((avail / 816) * 100) / 100));
      setZoom(fit);
    };
    computeFit();
    const ro = new ResizeObserver(computeFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [autoFit, expandedModal]);

  // Close expanded full-screen viewer on Escape
  useEffect(() => {
    if (!expandedModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setExpandedModal(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [expandedModal]);

  const totals = useMemo(() => computeReportTotals(report), [report]);
  const design = report.design;
  const headingColor = design.enabled ? design.headingColor : '#7030A0';
  const tableHeaderColor = design.enabled ? design.tableHeaderColor : '#7030A0';
  const bannerColor = design.enabled ? design.headerBannerColor : '#1B365D';
  const bannerTitle = design.enabled ? design.headerBannerTitle : 'PROJECT REPORT';
  const bodyFont = design.enabled && design.bodyFont ? design.bodyFont : 'Montserrat';

  const coverLogoSrc =
    (design.enabled && design.coverLogo.replacementDataUrl) || metadata?.media.coverLogoDataUrl || '';
  const headerLogoSrc =
    (design.enabled && design.headerLogo.replacementDataUrl) || metadata?.media.headerLogoDataUrl || '';
  const headerStarsSrc =
    (design.enabled && design.headerStars.replacementDataUrl) || metadata?.media.headerStarsDataUrl || '';

  // Scroll live preview to activeSection when section changes
  useEffect(() => {
    if (mode !== 'live' || !scrollRef.current) return;
    const idx = LIVE_PAGE_LABELS.findIndex((p) => p.section === activeSection);
    if (idx >= 0) setCurrentPage(idx + 1);
    const target = scrollRef.current.querySelector(`[data-preview-section="${activeSection}"]`);
    if (target) {
      programmaticScrollRef.current = Date.now() + 550;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeSection, mode]);

  // Live scroll tracking (rAF-throttled to prevent layout thrashing during smooth scrolling)
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let rafId: number | null = null;
    const measure = () => {
      rafId = null;
      if (Date.now() < programmaticScrollRef.current) return;
      const pages = Array.from(container.querySelectorAll('[data-doc-page]')) as HTMLElement[];
      if (pages.length === 0) return;
      const cRect = container.getBoundingClientRect();
      const targetLine = cRect.top + Math.min(180, cRect.height * 0.32);
      let bestIdx = 0;
      let bestDist = Infinity;
      pages.forEach((p, idx) => {
        const r = p.getBoundingClientRect();
        const dist = Math.abs(r.top - targetLine);
        if (r.top <= targetLine && r.bottom >= targetLine) {
          bestIdx = idx;
          bestDist = -1;
        } else if (bestDist >= 0 && dist < bestDist) {
          bestDist = dist;
          bestIdx = idx;
        }
      });
      setCurrentPage((prev) => (prev === bestIdx + 1 ? prev : bestIdx + 1));
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [mode, accurateData, expandedModal]);

  // Debounced accurate DOCX render when in accurate mode
  const triggerAccurateRender = async () => {
    setLoadingAccurate(true);
    setAccurateError(null);
    try {
      const res = await renderAccuratePreview(report);
      setAccurateData(res);
    } catch (err) {
      setAccurateError((err as Error).message);
    } finally {
      setLoadingAccurate(false);
    }
  };

  useEffect(() => {
    if (mode !== 'accurate') return;
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void triggerAccurateRender();
    }, 650);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [report, mode]);

  // Render client-side docx-preview when engine === 'client-docx-preview'
  useEffect(() => {
    if (
      mode !== 'accurate' ||
      accurateData?.engine !== 'client-docx-preview' ||
      (!accurateData.docxBytes && !accurateData.docxBase64)
    ) {
      return;
    }
    const host = docxHostRef.current;
    if (!host) return;
    host.innerHTML = '';

    let arrayBuf: ArrayBuffer;
    if (accurateData.docxBytes) {
      const copy = new Uint8Array(accurateData.docxBytes.byteLength);
      copy.set(accurateData.docxBytes);
      arrayBuf = copy.buffer;
    } else {
      const binStr = atob(accurateData.docxBase64!);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      arrayBuf = bytes.buffer;
    }

    let cancelled = false;
    Promise.all([import('docx-preview'), prepareDocxForBrowserPreview(arrayBuf)])
      .then(([{ renderAsync }, previewReadyBuf]) => {
        if (cancelled || !docxHostRef.current) return;
        return renderAsync(previewReadyBuf, docxHostRef.current, undefined, {
          className: 'docx',
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: true,
          breakPages: true,
          useBase64URL: true,
        }).then(() => {
          if (cancelled || !docxHostRef.current) return;
          const sections = docxHostRef.current.querySelectorAll('section.docx');
          sections.forEach((sec) => sec.setAttribute('data-doc-page', ''));
          setDocxRenderedPages(Math.max(1, sections.length));
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setAccurateError(`In-browser DOCX preview failed: ${String(err)}`);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accurateData, mode, expandedModal]);

  const totalLivePages = LIVE_PAGE_LABELS.length;
  const totalPages =
    mode === 'live'
      ? totalLivePages
      : accurateData?.engine === 'libreoffice' && accurateData.pages
        ? accurateData.pages.length
        : docxRenderedPages;

  const scrollToPage = (pageNum: number) => {
    const clamped = Math.max(1, Math.min(totalPages, pageNum));
    setCurrentPage(clamped);
    if (!scrollRef.current) return;
    const pages = scrollRef.current.querySelectorAll('[data-doc-page]');
    const el = pages[clamped - 1];
    if (el) {
      programmaticScrollRef.current = Date.now() + 550;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const renderPageHeader = () => (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        marginBottom: 20,
        marginTop: -24,
        marginLeft: -22,
        marginRight: -16,
      }}
    >
      <div
        style={{
          background: bannerColor,
          color: '#ffffff',
          padding: '10px 26px 10px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 380,
          fontWeight: 800,
          fontSize: 21,
          letterSpacing: '0.02em',
        }}
      >
        {(!design.enabled || design.headerStars.visible) && headerStarsSrc && (
          <img
            src={headerStarsSrc}
            alt=""
            style={{
              height: 28 * (design.enabled ? design.headerStars.scale : 1),
              transform: design.enabled
                ? `translate(${design.headerStars.offsetXIn * 96}px, ${design.headerStars.offsetYIn * 96}px)`
                : undefined,
            }}
          />
        )}
        <span>{bannerTitle}</span>
      </div>
      {(!design.enabled || design.headerLogo.visible) && headerLogoSrc && (
        <img
          src={headerLogoSrc}
          alt="Club Logo"
          style={{
            height: 46 * (design.enabled ? design.headerLogo.scale : 1),
            maxWidth: 165,
            objectFit: 'contain',
            flexShrink: 0,
            transform: design.enabled
              ? `translate(${design.headerLogo.offsetXIn * 96}px, ${design.headerLogo.offsetYIn * 96}px)`
              : undefined,
          }}
        />
      )}
    </div>
  );

  const pageStyle: React.CSSProperties = {
    paddingTop: `${(design.enabled ? design.marginTopIn : 1) * 72}px`,
    paddingBottom: `${(design.enabled ? design.marginBottomIn : 1) * 72}px`,
    paddingLeft: `${(design.enabled ? design.marginLeftIn : 1) * 72}px`,
    paddingRight: `${(design.enabled ? design.marginRightIn : 1) * 72}px`,
    fontFamily: `'${bodyFont}', 'Noto Sans Sinhala', 'Noto Sans Tamil', sans-serif`,
  };

  const sectionHeadingStyle: React.CSSProperties = {
    color: headingColor,
    fontSize: 19,
    fontWeight: 700,
    textDecoration: 'underline',
    margin: '0 0 12px',
  };

  const boxStyle: React.CSSProperties = {
    border: '1px solid #111111',
    padding: '8px 10px',
    minHeight: 72,
    wordBreak: 'break-word',
    fontSize: 12.5,
    marginBottom: 14,
  };

  const tblStyle: React.CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 12,
    marginBottom: 14,
  };

  const thStyle: React.CSSProperties = {
    background: tableHeaderColor,
    color: '#ffffff',
    padding: '6px 8px',
    border: '1px solid #333333',
    textAlign: 'left',
  };

  const tdStyle: React.CSSProperties = {
    padding: '6px 8px',
    border: '1px solid #888888',
    verticalAlign: 'top',
    wordBreak: 'break-word',
  };

  const renderPageFrame = (pageNum: number, section: SectionId, label: string, content: React.ReactNode, isLast = false) => (
    <div key={section} className="preview-page-wrap" style={{ marginBottom: isLast ? 8 : 26 }}>
      <div className="preview-page-label">
        <span>Page {pageNum} of {totalLivePages}</span>
        <span>·</span>
        <span>{label}</span>
      </div>
      <div
        className="doc-page"
        data-doc-page
        data-preview-section={section}
        style={
          section === 'cover'
            ? {
                ...pageStyle,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 34,
              }
            : pageStyle
        }
      >
        <div className="doc-page-border" />
        {content}
      </div>
    </div>
  );

  const disclaimerText =
    mode === 'live'
      ? 'Instant approximate preview while typing. Switch to "DOCX" for offline file inspection or "Word" for exact Microsoft Word page-by-page rendering.'
      : mode === 'word'
        ? 'Rendered directly by Microsoft Word Web Viewer from the exact exported .docx file. A temporary file is uploaded to private preview storage and automatically deleted when refreshed or closed.'
        : accurateData?.disclaimer || 'Generating accurate preview directly from the exported DOCX...';

  const viewerContent = (
    <aside
      className={`preview-pane${expandedModal ? ' preview-pane-expanded' : ''}`}
      data-tour="preview-pane"
      style={
        expandedModal
          ? { flex: 1, width: '100%', borderLeft: 'none' }
          : widthPx
            ? { width: widthPx }
            : { flex: 1, width: '100%', borderLeft: 'none' }
      }
    >
      <div className="preview-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <SlidingSegmented activeKey={`${mode}-${allowWordViewer ? 'w' : 'nw'}`}>
            <button
              type="button"
              className={mode === 'live' ? 'active' : ''}
              onClick={() => setMode('live')}
              title="Instant approximate preview while typing"
            >
              Live
            </button>
            <button
              type="button"
              className={mode === 'accurate' ? 'active' : ''}
              onClick={() => setMode('accurate')}
              title="Fast offline/in-browser DOCX preview"
            >
              DOCX
            </button>
            {allowWordViewer && (
              <button
                type="button"
                className={mode === 'word' ? 'active' : ''}
                onClick={() => setMode('word')}
                title="Exact Microsoft Word rendering of the exported .docx file"
              >
                Word
              </button>
            )}
          </SlidingSegmented>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className={`btn btn-sm btn-icon${showInfoTip ? ' btn-primary' : ''}`}
              onClick={() => setShowInfoTip((v) => !v)}
              title="Preview fidelity note"
            >
              <Info size={13.5} />
            </button>
            {showInfoTip && (
              <div className="preview-info-popover" role="note">
                <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 4 }}>
                  {mode === 'live'
                    ? 'Instant Live Preview'
                    : mode === 'word'
                      ? 'Exact Microsoft Word Preview'
                      : 'Local DOCX Preview'}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  {disclaimerText}
                </div>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
          {mode === 'word' ? (
            <>
              <button
                type="button"
                className={`btn btn-sm${wordIsStale ? ' btn-primary' : ''}`}
                title="Regenerate and refresh Microsoft Word preview"
                onClick={() => void triggerWordExactRender(report)}
                disabled={wordLoading}
              >
                <RefreshCw size={13} className={wordLoading ? 'anim-spin' : ''} />
                <span>{wordIsStale ? 'Update' : 'Refresh'}</span>
              </button>
              {wordViewerUrl && (
                <a
                  href={wordViewerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-sm btn-icon"
                  title="Open Exact Word preview in a new browser tab"
                >
                  <ExternalLink size={13.5} />
                </a>
              )}
            </>
          ) : (
            <>
              {mode === 'accurate' && (
                <button
                  type="button"
                  className="btn btn-sm btn-icon"
                  title="Re-render from generated DOCX"
                  onClick={() => void triggerAccurateRender()}
                  disabled={loadingAccurate}
                >
                  <RefreshCw size={13.5} className={loadingAccurate ? 'anim-spin' : ''} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-icon"
                onClick={() => scrollToPage(currentPage - 1)}
                disabled={currentPage <= 1}
                title="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              {mode === 'live' ? (
                <select
                  className="preview-page-select"
                  value={currentPage}
                  onChange={(e) => scrollToPage(Number(e.target.value))}
                  title="Jump to page"
                >
                  {LIVE_PAGE_LABELS.map((p, idx) => (
                    <option key={p.section} value={idx + 1}>
                      {idx + 1}/{totalLivePages} · {p.title}
                    </option>
                  ))}
                </select>
              ) : (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)', minWidth: 42, textAlign: 'center' }}>
                  {currentPage} / {totalPages}
                </span>
              )}
              <button
                type="button"
                className="btn btn-sm btn-icon"
                onClick={() => scrollToPage(currentPage + 1)}
                disabled={currentPage >= totalPages}
                title="Next page"
              >
                <ChevronRight size={14} />
              </button>

              <span className="topbar-divider" style={{ height: 16, margin: '0 2px' }} />

              <button
                type="button"
                className="btn btn-sm btn-icon"
                onClick={() => {
                  setAutoFit(false);
                  setZoom((z) => Math.max(0.32, Math.round((z - 0.1) * 100) / 100));
                }}
                title="Zoom out"
              >
                <ZoomOut size={13.5} />
              </button>
              <button
                type="button"
                className={`btn btn-sm ${autoFit ? 'btn-primary' : ''}`}
                style={{ padding: '3px 7px', minWidth: 42 }}
                onClick={() => setAutoFit(true)}
                title="Auto-fit page to viewer width"
              >
                {autoFit ? 'Fit' : `${Math.round(zoom * 100)}%`}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon"
                onClick={() => {
                  setAutoFit(false);
                  setZoom((z) => Math.min(1.4, Math.round((z + 0.1) * 100) / 100));
                }}
                title="Zoom in"
              >
                <ZoomIn size={13.5} />
              </button>
            </>
          )}
          {allowExpand && (
            <button
              type="button"
              className="btn btn-sm btn-icon"
              onClick={() => setExpandedModal((v) => !v)}
              title={expandedModal ? 'Exit expanded viewer (Esc)' : 'Expand viewer'}
            >
              {expandedModal ? <Minimize2 size={13.5} /> : <Maximize2 size={13.5} />}
            </button>
          )}
          {!expandedModal && toolbarExtra}
        </div>
      </div>

      {mode === 'word' ? (
        <div className="word-exact-container">
          {wordIsStale && !wordLoading && wordViewerUrl && (
            <div className="word-exact-stale-bar">
              <span>Report edited since last Word render.</span>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void triggerWordExactRender(report)}
              >
                <RefreshCw size={12.5} />
                <span>Update Word Preview</span>
              </button>
            </div>
          )}

          {wordError === 'CLOUD_REQUIRED' ? (
            <div className="word-exact-empty">
              <FileCheck2 size={28} style={{ color: 'var(--accent)' }} />
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                Exact Microsoft Word Preview requires Cloud Workspace
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 360, lineHeight: 1.55 }}>
                This mode renders your exact exported <code>.docx</code> using Microsoft Word&apos;s engine via temporary Vercel Blob storage. In offline/local mode, use the built-in <strong>DOCX</strong> tab.
              </p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setMode('accurate')}>
                Switch to Local DOCX Preview
              </button>
            </div>
          ) : wordError ? (
            <div className="word-exact-empty">
              <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--danger)' }}>
                Could not load Exact Word Preview
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 380, lineHeight: 1.5 }}>
                {wordError}
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void triggerWordExactRender(report)}
                >
                  <RefreshCw size={13} />
                  <span>Try Again</span>
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setMode('accurate')}>
                  Use Local DOCX
                </button>
              </div>
            </div>
          ) : (
            <div className="word-exact-frame-wrap">
              {(wordLoading || (wordViewerUrl && !wordIframeLoaded)) && (
                <div className="word-exact-loading-overlay">
                  <RefreshCw size={20} className="anim-spin" style={{ color: 'var(--accent)' }} />
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    {wordLoading
                      ? 'Building exact exported .docx...'
                      : 'Rendering inside Microsoft Word engine...'}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Byte-for-byte identical to Export DOCX · Auto-cleaned after preview
                  </div>
                </div>
              )}
              {wordViewerUrl && (
                <iframe
                  key={wordViewerUrl}
                  src={wordViewerUrl}
                  title="Exact Microsoft Word Preview"
                  className="word-exact-iframe"
                  referrerPolicy="no-referrer"
                  onLoad={() => setWordIframeLoaded(true)}
                />
              )}
            </div>
          )}
        </div>
      ) : (
      <div className="preview-scroll preview-studio-canvas" ref={scrollRef}>
        {mode === 'accurate' ? (
          <div style={{ margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
            {loadingAccurate && (
              <div className="card" style={{ maxWidth: 420, textAlign: 'center' }}>
                Generating DOCX and rendering accurate preview...
              </div>
            )}
            {accurateError && (
              <div className="card" style={{ maxWidth: 460, borderColor: 'var(--danger)', color: 'var(--danger)' }}>
                {accurateError}
              </div>
            )}
            {accurateData?.engine === 'libreoffice' && accurateData.pages && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18, alignItems: 'center' }}>
                {accurateData.pages.map((src, i) => (
                  <img
                    key={i}
                    data-doc-page
                    src={src}
                    alt={`Page ${i + 1}`}
                    style={{
                      width: 816 * zoom,
                      background: '#ffffff',
                      boxShadow: 'var(--shadow-page)',
                    }}
                  />
                ))}
              </div>
            )}
            {accurateData?.engine === 'client-docx-preview' && (
              <div className="docx-preview-host" ref={docxHostRef} style={{ zoom }} />
            )}
          </div>
        ) : (
          <div style={{ zoom, margin: '0 auto', flexShrink: 0 }}>
            {/* PAGE 1: COVER */}
            {renderPageFrame(
              1,
              'cover',
              'Cover Page',
              <>
                {(!design.enabled || design.coverLogo.visible) && coverLogoSrc && (
                  <img
                    src={coverLogoSrc}
                    alt="Rotaract Logo"
                    style={{
                      width: 390 * (design.enabled ? design.coverLogo.scale : 1),
                      maxWidth: '72%',
                      height: 'auto',
                      objectFit: 'contain',
                      marginBottom: 16,
                      transform: design.enabled
                        ? `translate(${design.coverLogo.offsetXIn * 96}px, ${design.coverLogo.offsetYIn * 96}px)`
                        : undefined,
                    }}
                  />
                )}
                <div
                  style={{
                    fontSize: 58,
                    fontWeight: 500,
                    letterSpacing: '-0.015em',
                    color: (design.enabled && design.coverTitleColor) || '#111111',
                  }}
                >
                  {design.enabled && design.coverTitleText !== undefined ? design.coverTitleText : 'Project Report'}
                </div>
                {(!design.enabled || design.coverDividerVisible !== false) && (
                  <div
                    style={{
                      width: '82%',
                      height: 1.5,
                      background: (design.enabled && design.coverDividerColor) || '#5b9bd5',
                    }}
                  />
                )}
                <div style={{ fontSize: 38, fontWeight: 500, wordBreak: 'break-word', maxWidth: '88%' }}>
                  “{report.projectName.trim() || 'PROJECT NAME'}”
                </div>
              </>
            )}

            {/* PAGE 2: SECTION 01 */}
            {renderPageFrame(
              2,
              'sec01',
              '01 · Initial',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>
                  {design.enabled && design.headingOverrides['Section 01']
                    ? design.headingOverrides['Section 01']
                    : 'Section 01: Initial'}
                </h3>
                {design.removeTemplateInstructions === false && (
                  <div style={{ color: '#dc2626', fontSize: 12, fontWeight: 700, marginBottom: 10 }}>* → Mandatory</div>
                )}
                <table style={tblStyle}>
                  <tbody>
                    {[
                      ['Project Name *', report.projectName],
                      ['Project Type *', report.projectType],
                      ['Clubs *', report.clubs],
                      ['Project Date *', report.projectDate],
                      ['Project Initiated Date *', report.projectInitiatedDate],
                      ['Venue *', report.venue],
                      ['Avenue *', report.avenue],
                      ['Secondary Avenue', report.secondaryAvenue],
                    ].map(([k, v], i) => (
                      <tr key={k} style={{ background: i % 2 === 0 ? '#ffffff' : '#f3f4f6' }}>
                        <td style={{ ...tdStyle, width: '36%', fontWeight: 700 }}>{k}</td>
                        <td style={tdStyle}>{v || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* PAGE 3: SECTION 02 */}
            {renderPageFrame(
              3,
              'sec02',
              '02 · Description',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>
                  {design.enabled && design.headingOverrides['Section 02']
                    ? design.headingOverrides['Section 02']
                    : 'Section 02: Description'}
                </h3>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Description *</div>
                <RichTextView value={report.projectDescription} style={boxStyle} />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>1. Focus Area 1 *</div>
                <RichTextView value={report.focusArea1} style={boxStyle} />
                {hasRichContent(report.focusArea2) && (
                  <>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>2. Focus Area 2</div>
                    <RichTextView value={report.focusArea2} style={boxStyle} />
                  </>
                )}
                {hasRichContent(report.focusArea3) && (
                  <>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>3. Focus Area 3</div>
                    <RichTextView value={report.focusArea3} style={boxStyle} />
                  </>
                )}
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Overall Goals and Takeaways *</div>
                <RichTextView value={report.overallGoalsAndTakeaways} style={boxStyle} />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Objectives & How Met *</div>
                <div style={boxStyle}>
                  {[
                    { n: 1, obj: report.objective1, met: report.howObjective1Met },
                    { n: 2, obj: report.objective2, met: report.howObjective2Met },
                    { n: 3, obj: report.objective3, met: report.howObjective3Met },
                  ]
                    .filter((x) => hasRichContent(x.obj) || hasRichContent(x.met))
                    .map((x) => (
                      <div key={x.n} style={{ marginBottom: 8 }}>
                        <div style={{ fontWeight: 600 }}>Objective {x.n}:</div>
                        <RichTextView value={x.obj} style={{ marginBottom: 3 }} />
                        {hasRichContent(x.met) && (
                          <>
                            <div style={{ fontWeight: 600, fontSize: 11.5, color: '#475569' }}>How met:</div>
                            <RichTextView value={x.met} />
                          </>
                        )}
                      </div>
                    ))}
                </div>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  Sustainable Development Goals * ({totals.sdgsMetCount} selected)
                </div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: 74 }}>SDG</th>
                      <th style={{ ...thStyle, width: 195 }}>Main Goal</th>
                      <th style={thStyle}>Sub-Goal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata?.sdgs && metadata.sdgs.length > 0 ? (
                      metadata.sdgs.map((sdg) => {
                        const chosen = (report.sdgSelections[sdg.number] || '').trim();
                        return (
                          <tr
                            key={sdg.number}
                            style={{ background: chosen ? '#f5f3ff' : '#ffffff' }}
                          >
                            <td style={{ ...tdStyle, fontWeight: chosen ? 700 : 500 }}>{sdg.label}</td>
                            <td style={tdStyle}>{sdg.mainGoal}</td>
                            <td
                              style={{
                                ...tdStyle,
                                fontWeight: chosen ? 600 : 400,
                                color: chosen ? '#111111' : '#6b7280',
                              }}
                            >
                              {chosen || '—'}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={3} style={tdStyle}>
                          {totals.sdgsMetSummary || 'None selected'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>

                <div style={{ fontWeight: 700, marginBottom: 6 }}>Rotary Focus Areas *</div>
                <table style={{ ...tblStyle, width: '78%' }}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: 58 }}>No.</th>
                      <th style={thStyle}>Rotary Focus Area</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rotaryFocusAreas.map((area, idx) => (
                      <tr key={idx} style={{ background: area ? '#f5f3ff' : '#ffffff' }}>
                        <td style={tdStyle}>{idx + 1}</td>
                        <td style={{ ...tdStyle, fontWeight: area ? 600 : 400, color: area ? '#111111' : '#6b7280' }}>
                          {area || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {hasRichContent(report.otherGoals) && (
                  <>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>Other Goals</div>
                    <RichTextView value={report.otherGoals} style={boxStyle} />
                  </>
                )}
              </>
            )}

            {/* PAGE 4: SECTION 03 */}
            {renderPageFrame(
              4,
              'sec03',
              '03 · Committee & Attendance',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 03: Committee & Attendance</h3>
                <table style={tblStyle}>
                  <tbody>
                    {[0, 1, 2].map((i) => (
                      <tr key={i}>
                        <td style={{ ...tdStyle, width: '32%', fontWeight: 700 }}>
                          Project Chair 0{i + 1}
                          {i === 0 ? ' *' : ''}
                        </td>
                        <td style={tdStyle}>{report.chairs[i] || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Project Committee *</div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Name</th>
                      <th style={thStyle}>Job Role</th>
                      <th style={thStyle}>Volunteer Hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.committee.map((m) => (
                      <tr key={m.id}>
                        <td style={tdStyle}>{m.name}</td>
                        <td style={tdStyle}>{m.role}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{m.volunteerHours}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                      <td style={tdStyle}>Total Volunteer Hours</td>
                      <td style={tdStyle} />
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{totals.totalVolunteerHours}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>
                  Project Attendance * (Total: {totals.totalParticipants})
                </div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Club / Group</th>
                      <th style={thStyle}>No. of Attendance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rotaractAttendance.map((r) => (
                      <tr key={r.id}>
                        <td style={tdStyle}>{r.clubName}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{r.count}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={tdStyle}>District Steering Committee</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>{report.dscAttendance || '0'}</td>
                    </tr>
                    {report.otherAttendance
                      .filter((o) => o.clubName.trim() || o.count.trim())
                      .map((o) => (
                        <tr key={o.id}>
                          <td style={tdStyle}>{o.clubName}</td>
                          <td style={{ ...tdStyle, textAlign: 'right' }}>{o.count}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </>
            )}

            {/* PAGE 5: SECTION 04 */}
            {renderPageFrame(
              5,
              'sec04',
              '04 · Finance',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 04: Finance</h3>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Incomes *</div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>What?</th>
                      <th style={thStyle}>Received Date</th>
                      <th style={thStyle}>Amount ({report.currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.incomes.map((inc) => (
                      <tr key={inc.id}>
                        <td style={tdStyle}>{inc.what}</td>
                        <td style={tdStyle}>{inc.date}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{inc.amount}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                      <td style={tdStyle}>Total Income</td>
                      <td style={tdStyle} />
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        {report.currency} {totals.totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Expenses *</div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>What?</th>
                      <th style={thStyle}>Paid Date</th>
                      <th style={thStyle}>Amount ({report.currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.expenses.map((exp) => (
                      <tr key={exp.id}>
                        <td style={tdStyle}>{exp.what}</td>
                        <td style={tdStyle}>{exp.date}</td>
                        <td style={{ ...tdStyle, textAlign: 'right' }}>{exp.amount}</td>
                      </tr>
                    ))}
                    <tr style={{ fontWeight: 700, background: '#f3f4f6' }}>
                      <td style={tdStyle}>Total Expenses</td>
                      <td style={tdStyle} />
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        {report.currency} {totals.totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </>
            )}

            {/* PAGE 6: SECTION 05 */}
            {renderPageFrame(
              6,
              'sec05',
              '05 · Planning & PR',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 05: Planning</h3>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Planning *</div>
                <RichTextView value={report.projectPlanning} style={boxStyle} />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Public Relations Plan *</div>
                <ol style={{ margin: '0 0 14px 20px', padding: 0, fontSize: 12.5 }}>
                  {report.prPlanTimeline.filter(Boolean).map((p, i) => (
                    <li key={i} style={{ marginBottom: 3 }}>
                      {p}
                    </li>
                  ))}
                </ol>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Public Relations Links *</div>
                <table style={tblStyle}>
                  <thead>
                    <tr>
                      <th style={thStyle}>URL</th>
                      <th style={thStyle}>Phase</th>
                      <th style={thStyle}>Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.prLinks.map((l) => (
                      <tr key={l.id}>
                        <td style={tdStyle}>{l.url}</td>
                        <td style={tdStyle}>{l.phase || 'Choose an item.'}</td>
                        <td style={tdStyle}>{l.paid || 'Choose an item.'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* PAGE 7: SECTION 06 */}
            {renderPageFrame(
              7,
              'sec06',
              '06 · Stakeholders',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 06: Stakeholders</h3>
                <table style={{ ...tblStyle, width: '60%' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Beneficiaries</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.beneficiaries.map((b, i) => (
                      <tr key={i}>
                        <td style={tdStyle}>{b || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <table style={{ ...tblStyle, width: '60%' }}>
                  <thead>
                    <tr>
                      <th style={thStyle}>Partners</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.partners.map((p, i) => (
                      <tr key={i}>
                        <td style={tdStyle}>{p || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* PAGE 8: SECTION 07 */}
            {renderPageFrame(
              8,
              'sec07',
              '07 · Outcomes & Scope',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 07: Outcomes & Scope</h3>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Outcomes: Short term</div>
                <RichTextView value={report.shortTermOutcomes} style={boxStyle} />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Project Outcomes: Long term</div>
                <RichTextView value={report.longTermOutcomes} style={boxStyle} />
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Scope for Improvement</div>
                <RichTextView value={report.scopeForImprovement} style={boxStyle} />
              </>
            )}

            {/* PAGE 9: SECTION 08 */}
            {renderPageFrame(
              9,
              'sec08',
              '08 · Photographs',
              <>
                {renderPageHeader()}
                <h3 style={sectionHeadingStyle}>Section 08: Photographs</h3>
                {design.removeTemplateInstructions === false && (
                  <div style={{ fontSize: 12, marginBottom: 12 }}>
                    Attach all photographs from event (pre/during/post) — {report.photos.length} photo(s) (
                    {report.photoLayoutMode === 'free' ? 'Free Canvas' : `${report.photoPreset}/page preset`})
                  </div>
                )}
                {report.photos.length === 0 ? (
                  <div style={{ color: '#6b7280', fontStyle: 'italic', fontSize: 12.5 }}>No photographs added yet.</div>
                ) : (
                  <>
                    {(['pre', 'during', 'post'] as PhotoGroup[]).map((grp) => {
                      const items = report.photos.filter((p) => p.group === grp);
                      if (items.length === 0) return null;
                      return (
                        <div key={grp} style={{ marginBottom: 14 }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: '#1B365D', marginBottom: 8 }}>
                            {PHOTO_GROUP_TITLES[grp]} ({items.length})
                          </div>
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: report.photoPreset >= 4 ? '1fr 1fr' : '1fr',
                              gap: 12,
                            }}
                          >
                            {items.slice(0, 12).map((p) => (
                              <div key={p.id} style={{ textAlign: 'center' }}>
                                <img
                                  src={p.dataUrl}
                                  alt={p.caption || p.fileName}
                                  loading="lazy"
                                  decoding="async"
                                  style={{ maxWidth: '100%', maxHeight: 210, objectFit: 'contain', borderRadius: 3 }}
                                />
                                {p.caption && (
                                  <div style={{ fontSize: 11, fontStyle: 'italic', marginTop: 4 }}>{p.caption}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    {report.photos.length > 12 && (
                      <div style={{ marginTop: 6, fontSize: 11.5, color: '#475569', textAlign: 'center', fontStyle: 'italic' }}>
                        All {report.photos.length} photos are included in Section 08 &amp; exported DOCX.
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {/* PAGE 10: ANNUAL REPORT SUMMARY */}
            {renderPageFrame(
              10,
              'summary',
              'Annual Report Summary',
              <>
                {renderPageHeader()}
                <h3 style={{ textAlign: 'center', fontSize: 20, fontWeight: 700, textDecoration: 'underline', marginBottom: 16 }}>
                  ANNUAL REPORT SUMMARY
                </h3>
                {design.removeTemplateInstructions === false && report.annualSummary.keepInstructions && (
                  <div style={{ marginBottom: 18, fontSize: 13 }}>
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>WHAT NEEDS TO BE INCLUDED:</div>
                    <ul style={{ margin: '0 0 0 22px', padding: 0 }}>
                      <li>The project chairs.</li>
                      <li>The total number of participants.</li>
                      <li>The total number of volunteer hours.</li>
                      <li>The sustainable development goals met.</li>
                      <li>Overall description of the project (small paragraph)</li>
                    </ul>
                  </div>
                )}
                <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                  <div>
                    <strong>Project Chairs:</strong>{' '}
                    {report.annualSummary.chairsOverride ?? (report.chairs.filter(Boolean).join(', ') || '—')}
                  </div>
                  <div>
                    <strong>Total Participants:</strong>{' '}
                    {report.annualSummary.totalParticipantsOverride ?? totals.totalParticipants}
                  </div>
                  <div>
                    <strong>Total Volunteer Hours:</strong>{' '}
                    {report.annualSummary.totalVolunteerHoursOverride ?? totals.totalVolunteerHours}
                  </div>
                  <div>
                    <strong>Sustainable Development Goals Met:</strong>{' '}
                    {report.annualSummary.sdgsMetOverride ?? (totals.sdgsMetSummary || 'None selected')}
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <strong>Overall Description:</strong>
                    <RichTextView
                      value={
                        hasRichContent(report.annualSummary.shortDescription)
                          ? report.annualSummary.shortDescription
                          : richTextToPlainText(report.projectDescription).slice(0, 400)
                      }
                      emptyFallback="—"
                      style={{ overflowWrap: 'anywhere', wordBreak: 'break-word', marginTop: 4 }}
                    />
                  </div>
                </div>
              </>,
              true
            )}
          </div>
        )}
      </div>
      )}
    </aside>
  );

  if (expandedModal) {
    return (
      <div className="modal-backdrop" style={{ zIndex: 150, padding: 12 }} onClick={() => setExpandedModal(false)}>
        <div
          className="modal-card"
          style={{ maxWidth: 1080, width: '96vw', height: '92dvh', overflow: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
        >
          {viewerContent}
        </div>
      </div>
    );
  }

  return viewerContent;
};

export const PreviewPane = React.memo(PreviewPaneInner);
