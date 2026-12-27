/**
 * Non-destructive AI Background Removal producing an 8-bit grayscale Alpha Mask PNG
 * (White 255 = visible subject, Black 0 = hidden background, Gray 1-254 = smooth hair/edge falloff).
 * Original RGB image pixels are NEVER deleted, erased, or modified!
 *
 * Uses @imgly/background-removal (local ONNX U2-Net/RMBG segmentation in WebAssembly)
 * with graceful automatic fallback to border-color GrabCut-style diffusion if offline/blocked.
 */

export interface BgRemovalMaskResult {
  maskDataUrl: string; // 8-bit grayscale PNG mask (white=keep, black=hide)
  width: number;
  height: number;
  engine: 'imgly-onnx' | 'edge-diffusion';
}

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('blob:') && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Converts any RGBA foreground cutout blob/image into a crisp 8-bit grayscale alpha mask PNG
 * matching the exact target native pixel dimensions.
 */
async function extractGrayscaleMaskFromRgba(
  rgbaBlob: Blob,
  targetW: number,
  targetH: number
): Promise<string> {
  const url = URL.createObjectURL(rgbaBlob);
  try {
    const img = await loadImg(url);
    if (!img) throw new Error('Failed to decode segmentation alpha.');
    const c = document.createElement('canvas');
    c.width = targetW;
    c.height = targetH;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const id = ctx.getImageData(0, 0, targetW, targetH);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      d[i] = a;
      d[i + 1] = a;
      d[i + 2] = a;
      d[i + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Fast, edge-preserving border-color flood + Gaussian falloff fallback mask generator
 * (runs 100% locally in <150ms when CDN WASM models are offline).
 */
function generateFallbackAlphaMask(
  img: HTMLImageElement,
  tolerance = 36,
  feather = 3
): string {
  const maxWork = 768;
  const s = Math.min(1, maxWork / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(8, Math.round(img.naturalWidth * s));
  const h = Math.max(8, Math.round(img.naturalHeight * s));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d')!;
  wctx.drawImage(img, 0, 0, w, h);
  const src = wctx.getImageData(0, 0, w, h).data;

  // Sample border palette (top, left, right edges)
  const samples: Array<[number, number, number]> = [];
  const step = Math.max(1, Math.floor(Math.min(w, h) / 40));
  for (let x = 0; x < w; x += step) {
    const t = x * 4;
    samples.push([src[t], src[t + 1], src[t + 2]]);
  }
  for (let y = 0; y < h; y += step) {
    const l = y * w * 4;
    const r = (y * w + (w - 1)) * 4;
    samples.push([src[l], src[l + 1], src[l + 2]]);
    samples.push([src[r], src[r + 1], src[r + 2]]);
  }

  const minDistToBg = (idx: number) => {
    const r = src[idx];
    const g = src[idx + 1];
    const b = src[idx + 2];
    let best = 1e9;
    for (let k = 0; k < samples.length; k++) {
      const dr = r - samples[k][0];
      const dg = g - samples[k][1];
      const db = b - samples[k][2];
      const dist = dr * dr + dg * dg + db * db;
      if (dist < best) best = dist;
    }
    return Math.sqrt(best);
  };

  const thresh = Math.max(18, tolerance * 1.9);
  const bg = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const tryPush = (px: number, py: number) => {
    const p = py * w + px;
    if (bg[p]) return;
    if (minDistToBg(p * 4) <= thresh) {
      bg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    tryPush(x, 0);
    tryPush(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    tryPush(0, y);
    tryPush(w - 1, y);
  }

  // BFS flood fill strictly connected to border so interior bright skin/clothing stays untouched!
  while (head < tail) {
    const p = queue[head++];
    const px = p % w;
    const py = (p - px) / w;
    if (px > 0) tryPush(px - 1, py);
    if (px < w - 1) tryPush(px + 1, py);
    if (py > 0) tryPush(px, py - 1);
    if (py < h - 1) tryPush(px, py + 1);
  }

  const maskData = wctx.createImageData(w, h);
  for (let p = 0; p < w * h; p++) {
    const v = bg[p] ? 0 : 255;
    const o = p * 4;
    maskData.data[o] = v;
    maskData.data[o + 1] = v;
    maskData.data[o + 2] = v;
    maskData.data[o + 3] = 255;
  }
  wctx.putImageData(maskData, 0, 0);

  // Upscale smoothly to exact native image dimensions with soft hair/edge feather!
  const out = document.createElement('canvas');
  out.width = img.naturalWidth;
  out.height = img.naturalHeight;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.filter = `blur(${Math.max(1.2, feather).toFixed(1)}px)`;
  octx.drawImage(work, 0, 0, out.width, out.height);
  octx.filter = 'none';
  return out.toDataURL('image/png');
}

/**
 * Generates an 8-bit grayscale non-destructive Layer Mask matching the layer's exact native dimensions.
 */
export async function runAutoRemoveBgMask(
  srcUrl: string,
  options?: {
    tolerance?: number;
    feather?: number;
    onProgress?: (msg: string) => void;
  }
): Promise<BgRemovalMaskResult> {
  const img = await loadImg(srcUrl);
  if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    throw new Error('Could not decode image pixels for background removal.');
  }
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;

  try {
    options?.onProgress?.('Running AI subject segmentation (local ONNX)…');
    const mod = await import('@imgly/background-removal');
    const removeBgFn = mod.removeBackground;
    if (typeof removeBgFn === 'function') {
      const resp = await fetch(srcUrl);
      const blob = await resp.blob();
      const resultBlob = await removeBgFn(blob, {
        output: { format: 'image/png', quality: 1 },
        progress: (key: string, current: number, total: number) => {
          if (total > 0) {
            const pct = Math.round((current / total) * 100);
            options?.onProgress?.(`AI BG Removal: ${key.includes('fetch') ? 'loading model' : 'segmenting'} ${pct}%`);
          }
        },
      });
      const maskDataUrl = await extractGrayscaleMaskFromRgba(resultBlob, natW, natH);
      return { maskDataUrl, width: natW, height: natH, engine: 'imgly-onnx' };
    }
  } catch (err) {
    console.warn('ONNX BG removal fallback activated:', err);
  }

  options?.onProgress?.('Generating edge-refined alpha mask…');
  const fallbackMask = generateFallbackAlphaMask(
    img,
    options?.tolerance ?? 36,
    options?.feather ?? 3
  );
  return { maskDataUrl: fallbackMask, width: natW, height: natH, engine: 'edge-diffusion' };
}

/**
 * Composites an 8-bit grayscale mask PNG onto a target canvas as a CSS mask-image data URL
 * (using the luminance as alpha so white = 100% opaque, black = 100% transparent).
 */
export async function grayscaleMaskToAlphaMaskUrl(
  grayscaleMaskUrl: string,
  extraStrokes?: { width: number; height: number; draw: (ctx: CanvasRenderingContext2D) => void }
): Promise<string> {
  const img = await loadImg(grayscaleMaskUrl);
  if (!img) return grayscaleMaskUrl;
  const w = img.naturalWidth || 512;
  const h = img.naturalHeight || 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  if (extraStrokes) {
    extraStrokes.draw(ctx);
  }
  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = 255;
    d[i + 1] = 255;
    d[i + 2] = 255;
    d[i + 3] = Math.round(lum);
  }
  ctx.putImageData(id, 0, 0);
  return c.toDataURL('image/png');
}
