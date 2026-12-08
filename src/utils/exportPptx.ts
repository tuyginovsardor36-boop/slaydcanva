import PptxGenJS from 'pptxgenjs';
import { FONT_OPTIONS, PPTX_CANVAS } from '../data/defaults';
import { CanvasPage } from '../types/editor';
import { triggerSafeFileDownload } from './safeDownload';

function parseColorWithAlpha(
  color?: string,
  fallback = '0F172A',
  opacityMultiplier?: number
): { color: string; transparency?: number } {
  const clampOpacity = (alpha: number) => {
    const mult = typeof opacityMultiplier === 'number' && Number.isFinite(opacityMultiplier) ? opacityMultiplier : 1;
    const effective = Math.max(0, Math.min(1, alpha * mult));
    const trans = Math.round((1 - effective) * 100);
    return trans > 0 ? Math.min(99, trans) : undefined;
  };

  if (!color || color === 'transparent') {
    return { color: fallback, transparency: clampOpacity(1) };
  }
  const trimmed = color.trim();
  const rgbaMatch = trimmed.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i);
  if (rgbaMatch) {
    const toHex = (n: string) =>
      Math.max(0, Math.min(255, Math.round(Number(n) || 0)))
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
    const hex = `${toHex(rgbaMatch[1])}${toHex(rgbaMatch[2])}${toHex(rgbaMatch[3])}`;
    const alpha = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    return { color: hex, transparency: clampOpacity(Number.isFinite(alpha) ? alpha : 1) };
  }

  let hex = trimmed.replace('#', '').toUpperCase();
  let alpha = 1;
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  } else if (hex.length === 8) {
    const aByte = parseInt(hex.slice(6, 8), 16);
    if (Number.isFinite(aByte)) alpha = aByte / 255;
    hex = hex.slice(0, 6);
  }
  if (!/^[0-9A-F]{6}$/.test(hex)) {
    hex = fallback;
  }
  return { color: hex, transparency: clampOpacity(alpha) };
}

function cleanHex(color?: string, fallback = '0F172A'): string {
  return parseColorWithAlpha(color, fallback).color;
}

function mapFontFamily(cssFont?: string): string {
  const match = FONT_OPTIONS.find((f) => f.value === cssFont);
  return match ? match.exportFont : 'Arial';
}

async function prepareImageForPptx(
  dataUrl: string,
  width: number,
  height: number,
  imageFit?: 'contain' | 'cover',
  borderRadius?: number,
  renderScale = 1.6,
  cache?: Map<string, string>,
  preferJpeg = false
): Promise<string> {
  const needsCanvasProcessing =
    dataUrl.startsWith('data:image/svg+xml') || imageFit === 'cover' || (borderRadius && borderRadius > 0);
  if (!needsCanvasProcessing) {
    return dataUrl;
  }

  const cacheKey = `${width}x${height}|${imageFit || ''}|${borderRadius || 0}|${renderScale}|${preferJpeg ? 'jpg' : 'png'}|${dataUrl}`;
  if (cache?.has(cacheKey)) {
    return cache.get(cacheKey)!;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const targetW = Math.max(40, Math.round(width * renderScale));
      const targetH = Math.max(40, Math.round(height * renderScale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      if (preferJpeg && !(borderRadius && borderRadius > 0)) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      if (borderRadius && borderRadius > 0) {
        const r = Math.min(borderRadius * renderScale, targetW / 2, targetH / 2);
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.lineTo(targetW - r, 0);
        ctx.quadraticCurveTo(targetW, 0, targetW, r);
        ctx.lineTo(targetW, targetH - r);
        ctx.quadraticCurveTo(targetW, targetH, targetW - r, targetH);
        ctx.lineTo(r, targetH);
        ctx.quadraticCurveTo(0, targetH, 0, targetH - r);
        ctx.lineTo(0, r);
        ctx.quadraticCurveTo(0, 0, r, 0);
        ctx.closePath();
        ctx.clip();
      }

      if (imageFit === 'cover' && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const srcRatio = img.naturalWidth / img.naturalHeight;
        const dstRatio = targetW / targetH;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;
        if (srcRatio > dstRatio) {
          sw = img.naturalHeight * dstRatio;
          sx = (img.naturalWidth - sw) / 2;
        } else {
          sh = img.naturalWidth / dstRatio;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
      } else {
        ctx.drawImage(img, 0, 0, targetW, targetH);
      }

      const encoded =
        preferJpeg && !(borderRadius && borderRadius > 0)
          ? canvas.toDataURL('image/jpeg', 0.86)
          : canvas.toDataURL('image/png');
      if (cache) {
        cache.set(cacheKey, encoded);
      }
      resolve(encoded);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export interface ExportedFileResult {
  blob: Blob;
  fileName: string;
}

export async function exportToPptx(
  pages: CanvasPage[],
  title: string,
  options?: { download?: boolean }
): Promise<ExportedFileResult> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9'; // 10 x 5.625 inches
  pptx.title = title || 'SlaydCanva Taqdimot';

  const scaleX = 10 / PPTX_CANVAS.width;
  const scaleY = 5.625 / PPTX_CANVAS.height;
  const isLargeOrMobile =
    pages.length > 10 || (typeof window !== 'undefined' && window.innerWidth < 768);
  const bgRenderScale = isLargeOrMobile ? 1.35 : 1.75;
  const imgRenderScale = isLargeOrMobile ? 1.4 : 1.8;
  const imageCache = new Map<string, string>();

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const slide = pptx.addSlide();
    if (page.backgroundImage) {
      const isPhotoBg = !page.backgroundImage.startsWith('data:image/svg+xml');
      const bgData = await prepareImageForPptx(
        page.backgroundImage,
        PPTX_CANVAS.width,
        PPTX_CANVAS.height,
        isPhotoBg ? 'cover' : undefined,
        undefined,
        bgRenderScale,
        imageCache,
        true
      );
      slide.background = { data: bgData };
    } else {
      slide.background = { color: cleanHex(page.background, 'FFFFFF') };
    }

    for (const el of page.elements) {
      const x = Number((el.x * scaleX).toFixed(3));
      const y = Number((el.y * scaleY).toFixed(3));
      const w = Math.max(0.05, Number((el.width * scaleX).toFixed(3)));
      const h = Math.max(0.03, Number((el.height * scaleY).toFixed(3)));

      if (el.type === 'text') {
        const fontPt = Math.max(7, Math.round((el.fontSize || 18) * 0.75));
        slide.addText(el.text || '', {
          x,
          y,
          w,
          h,
          fontFace: mapFontFamily(el.fontFamily),
          fontSize: fontPt,
          bold: el.fontWeight === 'bold',
          italic: el.fontStyle === 'italic',
          underline: el.textDecoration === 'underline' ? { style: 'sng' } : undefined,
          align: el.textAlign || 'left',
          valign: 'top',
          color: cleanHex(el.color, '0F172A'),
          margin: el.padding !== undefined ? el.padding * 0.01 : 0.04,
          wrap: true,
        });
      } else if (el.type === 'rect') {
        const hasRadius = (el.borderRadius || 0) > 0;
        const shapeType = hasRadius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
        const hasStroke = el.stroke && el.stroke !== 'transparent' && (el.strokeWidth || 0) > 0;
        const parsedFill =
          el.fill && el.fill !== 'transparent'
            ? parseColorWithAlpha(el.fill, 'E2E8F0', el.opacity)
            : null;
        const parsedStroke = hasStroke ? parseColorWithAlpha(el.stroke, 'CBD5E1') : null;
        slide.addShape(shapeType, {
          x,
          y,
          w,
          h,
          fill: parsedFill
            ? {
                color: parsedFill.color,
                ...(parsedFill.transparency !== undefined ? { transparency: parsedFill.transparency } : {}),
              }
            : undefined,
          line: parsedStroke
            ? {
                color: parsedStroke.color,
                pt: Math.max(0.5, el.strokeWidth || 1),
                ...(parsedStroke.transparency !== undefined ? { transparency: parsedStroke.transparency } : {}),
              }
            : { color: parsedFill?.color || 'E2E8F0', width: 0 },
          rectRadius: hasRadius ? Math.min(0.4, (el.borderRadius || 0) / 40) : undefined,
        });
      } else if (el.type === 'circle') {
        const hasStroke = el.stroke && el.stroke !== 'transparent' && (el.strokeWidth || 0) > 0;
        const parsedFill =
          el.fill && el.fill !== 'transparent'
            ? parseColorWithAlpha(el.fill, 'DBEAFE', el.opacity)
            : null;
        const parsedStroke = hasStroke ? parseColorWithAlpha(el.stroke, '2563EB') : null;
        slide.addShape(pptx.ShapeType.ellipse, {
          x,
          y,
          w,
          h,
          fill: parsedFill
            ? {
                color: parsedFill.color,
                ...(parsedFill.transparency !== undefined ? { transparency: parsedFill.transparency } : {}),
              }
            : undefined,
          line: parsedStroke
            ? {
                color: parsedStroke.color,
                pt: Math.max(0.5, el.strokeWidth || 1),
                ...(parsedStroke.transparency !== undefined ? { transparency: parsedStroke.transparency } : {}),
              }
            : { color: parsedFill?.color || 'DBEAFE', width: 0 },
        });
      } else if (el.type === 'image' && el.src) {
        const imgData = await prepareImageForPptx(
          el.src,
          Math.round(el.width),
          Math.round(el.height),
          el.imageFit,
          el.borderRadius,
          imgRenderScale,
          imageCache,
          el.imageFit === 'cover' && !(el.borderRadius && el.borderRadius > 0)
        );
        slide.addImage({
          data: imgData,
          x,
          y,
          w,
          h,
        });
      }
    }

    if (pIdx > 0 && pIdx % 6 === 0) {
      await new Promise((r) => window.setTimeout(r, 10));
    }
  }

  const safeName = (title || 'SlaydCanva-taqdimot').trim().replace(/[\\/:*?"<>|]/g, '_');
  const fileName = `${safeName}.pptx`;
  const rawBlob = (await pptx.write({ outputType: 'blob' })) as Blob;
  if (options?.download !== false) {
    await triggerSafeFileDownload({ blob: rawBlob, fileName });
  }
  return { blob: rawBlob, fileName };
}
