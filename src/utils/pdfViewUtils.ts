export type PdfZoomSetting = 'fit' | number;

export interface PdfDisplayMetrics {
  fitScale: number;
  displayScale: number;
  cssWidth: number;
  cssHeight: number;
  renderScale: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Checks whether extracted page text is merely a scanned/empty placeholder marker
 * rather than genuine book text.
 */
export function isPlaceholderPageText(text: string): boolean {
  const trimmed = (text || '').trim();
  return !trimmed || /^\[صفحة \d+[:\]]/.test(trimmed);
}

/**
 * Computes comfortable, eye-friendly PDF page display dimensions so high-DPI
 * scanned pages (even 2480x3508) fit neatly inside the reader viewport without
 * horizontal overflow or exhausting full-bleed scaling, while rendering the
 * backing canvas at sharp HiDPI resolution.
 */
export function computeComfortablePdfScale(params: {
  pageWidth: number;
  pageHeight: number;
  containerWidth?: number;
  containerHeight?: number;
  zoomSetting?: PdfZoomSetting;
  devicePixelRatio?: number;
}): PdfDisplayMetrics {
  const safePageW = Math.max(100, params.pageWidth || 595);
  const safePageH = Math.max(100, params.pageHeight || 842);
  const availW = Math.max(260, (params.containerWidth || 720) - 48);
  const availH = Math.max(340, (params.containerHeight || 720) - 72);

  // Cap comfortable desktop reading width at 600px and height at 640px in fit mode
  const targetMaxW = Math.min(600, availW);
  const targetMaxH = Math.min(640, availH);

  const widthFit = targetMaxW / safePageW;
  const heightFit = targetMaxH / safePageH;
  const fitScale = clamp(Math.min(widthFit, heightFit), 0.15, 1.3);

  const zoom = params.zoomSetting === 'fit' || !params.zoomSetting ? 1 : params.zoomSetting;
  const displayScale = clamp(fitScale * zoom, 0.15, 2.5);

  const cssWidth = Math.max(180, Math.floor(safePageW * displayScale));
  const cssHeight = Math.max(220, Math.floor(safePageH * displayScale));

  const dpr = clamp(params.devicePixelRatio || 1, 1, 2);
  const desiredRenderScale = Math.max(displayScale * dpr, displayScale * 1.5, 1.25);
  const maxSafeScaleForCanvas = 2200 / safePageW;
  const renderScale = clamp(Math.min(desiredRenderScale, maxSafeScaleForCanvas), displayScale, 2.8);

  return {
    fitScale,
    displayScale,
    cssWidth,
    cssHeight,
    renderScale,
  };
}

/**
 * Reliable plain-text clipboard helper with execCommand fallback for WebViews / file://.
 */
export async function copyTextReliable(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}

  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '-9999px';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (ok) return true;
    } catch {}
  }

  return false;
}

/**
 * Writes a PNG image Blob to the system clipboard when ClipboardItem is supported.
 */
export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  if (!blob || typeof navigator === 'undefined') return false;
  try {
    const ClipboardItemCtor = (window as any).ClipboardItem;
    if (ClipboardItemCtor && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItemCtor({ 'image/png': blob })]);
      return true;
    }
  } catch {}
  return false;
}
