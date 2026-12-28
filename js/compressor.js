import * as fflate from '../vendor/fflate.esm.js';

export const ARCHIVE_EXTENSIONS = new Set([
  'zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2',
  'xz', 'txz', 'cab', 'iso', 'wim', 'arj', 'lzh', 'lzma', 'z'
]);

export const IMAGE_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'jpe', 'jfif', 'png', 'webp', 'bmp',
  'gif', 'avif', 'heic', 'heif', 'tif', 'tiff'
]);

export function getExtension(path) {
  const clean = String(path || '').split('?')[0];
  const base = clean.split('/').pop().split('\\').pop();
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

export function isArchiveFileName(name) {
  const lower = String(name || '').toLowerCase();
  if (/\.(tar\.gz|tar\.bz2|tar\.xz|tar\.zst)$/i.test(lower)) return true;
  return ARCHIVE_EXTENSIONS.has(getExtension(lower));
}

export function detectImageMime(bytes, fileName = '') {
  if (bytes && bytes.byteLength >= 12) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return 'image/png';
    }
    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    // GIF: GIF87a / GIF89a
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      return 'image/gif';
    }
    // BMP: BM
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return 'image/bmp';
    }
    // TIFF: II*\0 or MM\0*
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
    ) {
      return 'image/tiff';
    }
    // ISO BMFF (HEIC / AVIF): ....ftyp<brand>
    if (
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70
    ) {
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
      if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
        return 'image/heic';
      }
      if (['avif', 'avis'].includes(brand)) {
        return 'image/avif';
      }
    }
  }

  const ext = getExtension(fileName);
  if (!IMAGE_EXTENSIONS.has(ext)) return null;
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'jpe' || ext === 'jfif') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'avif') return 'image/avif';
  if (ext === 'heic' || ext === 'heif') return 'image/heic';
  if (ext === 'tif' || ext === 'tiff') return 'image/tiff';
  return null;
}

export function isImageEntry(fileName, bytes) {
  const ext = getExtension(fileName);
  if (IMAGE_EXTENSIONS.has(ext)) return true;
  if (!ext && bytes) {
    return detectImageMime(bytes, fileName) !== null;
  }
  return false;
}

/**
 * Computes a strict byte ceiling so the resulting file is GUARANTEED to be < targetKB
 * in BOTH decimal KB (1000 B, strict web validators) AND binary KiB (1024 B, Windows Explorer).
 * Example for 250 KB: returns 249,000 bytes (249.0 KB decimal / 243.2 КБ in Windows Explorer).
 */
export function computeStrictMaxBytes(targetKB) {
  const kb = Math.max(5, Number(targetKB) || 250);
  const decimalBytes = Math.floor(kb * 1000);
  const safetyBuffer = Math.min(1000, Math.max(128, Math.floor(decimalBytes * 0.004)));
  return Math.max(1024, decimalBytes - safetyBuffer);
}

let utifLoadedPromise = null;
let heicLoadedPromise = null;
let webpSupportedCache = null;

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Не удалось загрузить модуль ${src}`));
    document.head.appendChild(script);
  });
}

async function ensureUtif() {
  if (window.UTIF) return window.UTIF;
  if (!utifLoadedPromise) {
    // Provide pako.inflate shim via fflate for Deflate-compressed TIFFs
    window.pako = window.pako || {
      inflate: (data) => fflate.decompressSync(data instanceof Uint8Array ? data : new Uint8Array(data))
    };
    utifLoadedPromise = loadScriptOnce(new URL('../vendor/UTIF.js', import.meta.url).href);
  }
  await utifLoadedPromise;
  return window.UTIF;
}

async function ensureHeic2Any() {
  if (window.heic2any) return window.heic2any;
  if (!heicLoadedPromise) {
    heicLoadedPromise = loadScriptOnce(new URL('../vendor/heic2any.min.js', import.meta.url).href);
  }
  await heicLoadedPromise;
  return window.heic2any;
}

async function supportsWebpEncoding() {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const c = createWorkCanvas(4, 4);
    const blob = await canvasToBlob(c, 'image/webp', 0.8);
    webpSupportedCache = Boolean(blob && blob.type === 'image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

function createWorkCanvas(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function canvasToBlob(canvas, mimeType, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: mimeType, quality });
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Ошибка кодирования изображения в Canvas'));
      },
      mimeType,
      quality
    );
  });
}

async function decodeViaImgElement(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось декодировать изображение'));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const c = createWorkCanvas(width, height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);
    return {
      source: c,
      width,
      height,
      cleanup: () => {}
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeBitmapFromBlob(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => {
          try {
            bmp.close();
          } catch {}
        }
      };
    } catch {
      try {
        const bmp = await createImageBitmap(blob);
        return {
          source: bmp,
          width: bmp.width,
          height: bmp.height,
          cleanup: () => {
            try {
              bmp.close();
            } catch {}
          }
        };
      } catch {
        // Fallback to <img> element
      }
    }
  }
  return decodeViaImgElement(blob);
}

async function decodeImageBytes(bytes, fileName) {
  const mime = detectImageMime(bytes, fileName) || 'application/octet-stream';

  if (mime === 'image/tiff') {
    const UTIF = await ensureUtif();
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const ifds = UTIF.decode(buf);
    if (!ifds || ifds.length === 0) {
      throw new Error('Пустой или повреждённый TIFF-файл');
    }
    UTIF.decodeImage(buf, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]);
    const width = ifds[0].width;
    const height = ifds[0].height;
    const canvas = createWorkCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const imgData = new ImageData(new Uint8ClampedArray(rgba.buffer), width, height);
    ctx.putImageData(imgData, 0, 0);
    return {
      source: canvas,
      width,
      height,
      detectedMime: mime,
      cleanup: () => {}
    };
  }

  if (mime === 'image/heic') {
    const rawBlob = new Blob([bytes], { type: 'image/heic' });
    try {
      const decoded = await decodeBitmapFromBlob(rawBlob);
      return { ...decoded, detectedMime: mime };
    } catch {
      const heic2any = await ensureHeic2Any();
      const converted = await heic2any({
        blob: rawBlob,
        toType: 'image/jpeg',
        quality: 0.94
      });
      const firstBlob = Array.isArray(converted) ? converted[0] : converted;
      const decoded = await decodeBitmapFromBlob(firstBlob);
      return { ...decoded, detectedMime: mime };
    }
  }

  const blob = new Blob([bytes], { type: mime });
  const decoded = await decodeBitmapFromBlob(blob);
  return { ...decoded, detectedMime: mime };
}

/**
 * High-quality progressive halving downscale to prevent aliasing/moiré on high-MP photos.
 */
function renderResizedCanvas(source, srcW, srcH, dstW, dstH, fillWhiteBackground) {
  let curSource = source;
  let curW = srcW;
  let curH = srcH;

  // Step-down by 50% while more than 2x larger than destination
  while (curW * 0.5 > dstW * 1.15 && curH * 0.5 > dstH * 1.15) {
    const nextW = Math.max(dstW, Math.round(curW * 0.5));
    const nextH = Math.max(dstH, Math.round(curH * 0.5));
    const stepCanvas = createWorkCanvas(nextW, nextH);
    const stepCtx = stepCanvas.getContext('2d');
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(curSource, 0, 0, nextW, nextH);
    curSource = stepCanvas;
    curW = nextW;
    curH = nextH;
  }

  const finalCanvas = createWorkCanvas(dstW, dstH);
  const ctx = finalCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fillWhiteBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dstW, dstH);
  }
  ctx.drawImage(curSource, 0, 0, dstW, dstH);
  return finalCanvas;
}

export function replaceExtension(filePath, newExt) {
  const slashIdx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  const dotIdx = filePath.lastIndexOf('.');
  if (dotIdx > slashIdx + 1) {
    return filePath.slice(0, dotIdx) + '.' + newExt;
  }
  return filePath + '.' + newExt;
}

/**
 * Compresses a single image so that output bytes are STRICTLY <= strictMaxBytes (< targetKB).
 */
export async function compressImageToLimit(bytes, filePath, settings = {}) {
  const maxSizeKB = Math.max(5, Number(settings.maxSizeKB) || 250);
  const strictMaxBytes = computeStrictMaxBytes(maxSizeKB);
  const outputFormat = settings.outputFormat || 'auto'; // 'auto' | 'jpeg' | 'webp'
  const maxDimensionSetting = settings.maxDimension || 'auto'; // 'auto' | 'keep' | number
  const skipIfUnderLimit = settings.skipIfUnderLimit !== false;

  const origSize = bytes.byteLength;
  const detectedMime = detectImageMime(bytes, filePath);

  // Determine if we can keep original untouched when already strictly under limit
  if (skipIfUnderLimit && origSize <= strictMaxBytes) {
    const wantsForcedWebp = outputFormat === 'webp' && detectedMime !== 'image/webp';
    const wantsForcedJpeg = outputFormat === 'jpeg' && detectedMime !== 'image/jpeg';
    if (!wantsForcedWebp && !wantsForcedJpeg) {
      // Read dimensions lightly if possible for UI report
      let width = null;
      let height = null;
      try {
        const decoded = await decodeImageBytes(bytes, filePath);
        width = decoded.width;
        height = decoded.height;
        decoded.cleanup();
      } catch {}
      return {
        status: 'kept',
        path: filePath,
        originalPath: filePath,
        data: bytes,
        originalSize: origSize,
        newSize: origSize,
        origWidth: width,
        origHeight: height,
        newWidth: width,
        newHeight: height,
        quality: 1,
        mimeType: detectedMime || 'image/jpeg'
      };
    }
  }

  // Decode image
  const decoded = await decodeImageBytes(bytes, filePath);
  const origW = decoded.width;
  const origH = decoded.height;

  if (!origW || !origH) {
    decoded.cleanup();
    throw new Error('Некорректные размеры изображения');
  }

  try {
    // Choose target MIME type
    let targetMime = 'image/jpeg';
    if (outputFormat === 'webp') {
      targetMime = (await supportsWebpEncoding()) ? 'image/webp' : 'image/jpeg';
    } else if (outputFormat === 'auto') {
      if (detectedMime === 'image/webp' && (await supportsWebpEncoding())) {
        targetMime = 'image/webp';
      } else {
        targetMime = 'image/jpeg';
      }
    }

    const fillWhite = targetMime === 'image/jpeg';
    const targetExt = targetMime === 'image/webp' ? 'webp' : 'jpg';
    const currentExt = getExtension(filePath);
    const keepSameExt =
      (targetExt === 'jpg' && (currentExt === 'jpg' || currentExt === 'jpeg')) ||
      (targetExt === 'webp' && currentExt === 'webp');
    const outPath = keepSameExt ? filePath : replaceExtension(filePath, targetExt);

    // Compute smart starting resolution
    let scale = 1.0;
    const maxOrigSide = Math.max(origW, origH);

    if (typeof maxDimensionSetting === 'number' && maxDimensionSetting > 0) {
      if (maxOrigSide > maxDimensionSetting) {
        scale = maxDimensionSetting / maxOrigSide;
      }
    } else if (maxDimensionSetting === 'auto') {
      // Heuristic: ~16 pixels per target byte gives ~0.5 bits/pixel ceiling before quality search.
      // For 250 KB (~249,000 B), maxPixels ~ 4,000,000 (~2300x1730), avoiding pointless 24MP passes.
      const maxInitialPixels = Math.max(640 * 480, strictMaxBytes * 16.5);
      const origPixels = origW * origH;
      if (origPixels > maxInitialPixels) {
        scale = Math.sqrt(maxInitialPixels / origPixels);
      }
    }

    let bestBlob = null;
    let bestW = origW;
    let bestH = origH;
    let bestQuality = 0.85;

    // Stage 1: Balanced resolution + quality search (keeps quality >= 0.56 for crisp photos)
    for (let pass = 0; pass < 12; pass++) {
      const w = Math.max(16, Math.round(origW * scale));
      const h = Math.max(16, Math.round(origH * scale));
      const canvas = renderResizedCanvas(decoded.source, origW, origH, w, h, fillWhite);

      // Quick check at high quality (0.88)
      const highQ = 0.88;
      const highBlob = await canvasToBlob(canvas, targetMime, highQ);
      if (highBlob.size <= strictMaxBytes) {
        bestBlob = highBlob;
        bestW = w;
        bestH = h;
        bestQuality = highQ;
        break;
      }

      // Check floor quality for clean visual appearance at this resolution
      const minCleanQ = pass < 5 ? 0.58 : pass < 8 ? 0.46 : 0.34;
      const lowBlob = await canvasToBlob(canvas, targetMime, minCleanQ);

      if (lowBlob.size <= strictMaxBytes) {
        bestBlob = lowBlob;
        bestW = w;
        bestH = h;
        bestQuality = minCleanQ;

        // Binary search between [minCleanQ, highQ] to maximize visual quality under strictMaxBytes
        let lo = minCleanQ;
        let hi = highQ;
        for (let iter = 0; iter < 5; iter++) {
          if (bestBlob.size >= strictMaxBytes * 0.93) break;
          const mid = Number(((lo + hi) * 0.5).toFixed(3));
          const midBlob = await canvasToBlob(canvas, targetMime, mid);
          if (midBlob.size <= strictMaxBytes) {
            bestBlob = midBlob;
            bestQuality = mid;
            lo = mid;
          } else {
            hi = mid;
          }
        }
        break;
      }

      if (w <= 16 && h <= 16) break;
      // Estimate next scale factor intelligently based on how far lowBlob.size was over strictMaxBytes
      const ratio = strictMaxBytes / lowBlob.size;
      const adaptiveStep = Math.min(0.84, Math.max(0.55, Math.sqrt(ratio) * 0.95));
      scale *= adaptiveStep;
    }

    // Stage 2: Guaranteed fallback if an extreme tiny limit (e.g. 5 KB) still wasn't reached
    while (!bestBlob || bestBlob.size > strictMaxBytes) {
      scale *= 0.7;
      const w = Math.max(8, Math.round(origW * scale));
      const h = Math.max(8, Math.round(origH * scale));
      const canvas = renderResizedCanvas(decoded.source, origW, origH, w, h, fillWhite);
      const fallbackBlob = await canvasToBlob(canvas, targetMime, 0.25);
      bestBlob = fallbackBlob;
      bestW = w;
      bestH = h;
      bestQuality = 0.25;
      if (w <= 8 && h <= 8) break;
    }

    const outBytes = new Uint8Array(await bestBlob.arrayBuffer());

    return {
      status: 'compressed',
      path: outPath,
      originalPath: filePath,
      data: outBytes,
      originalSize: origSize,
      newSize: outBytes.byteLength,
      origWidth: origW,
      origHeight: origH,
      newWidth: bestW,
      newHeight: bestH,
      quality: bestQuality,
      mimeType: targetMime
    };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Packs processed entries into a standard UTF-8 ZIP archive (Uint8Array -> Blob).
 * Uses level 0 (STORE) for already-compressed JPEG/WebP images (instantaneous, zero wasted CPU)
 * and level 6 (DEFLATE) for non-image files.
 */
export async function buildOutputZipBlob(entries, onProgress) {
  const zipTree = {};
  const total = entries.length;
  for (let i = 0; i < total; i++) {
    const entry = entries[i];
    const cleanPath = entry.outputPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const ext = getExtension(cleanPath);
    const alreadyCompressed = [
      'jpg', 'jpeg', 'webp', 'png', 'gif', 'avif', 'zip', 'rar', '7z', 'mp4'
    ].includes(ext);
    zipTree[cleanPath] = [
      entry.data,
      {
        level: alreadyCompressed ? 0 : 6,
        mtime: entry.mtime ? new Date(entry.mtime) : new Date()
      }
    ];
    if (onProgress && i % 25 === 0) {
      onProgress(Math.round(((i + 1) / Math.max(1, total)) * 60));
    }
  }

  // Yield a frame so progress UI paints before synchronous ZIP assembly
  await new Promise((r) => setTimeout(r, 10));
  const zippedBytes = fflate.zipSync(zipTree, { level: 0 });
  if (onProgress) onProgress(100);
  return new Blob([zippedBytes], { type: 'application/zip' });
}
