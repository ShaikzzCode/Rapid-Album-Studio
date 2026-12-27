import { SelectionPoint } from '../types/album';

/**
 * Multi-band / luminance-matched seamless Patch Tool blender (Adobe Photoshop style).
 * Splits both the destination patch and the sampled source texture into:
 *   - Low-frequency illumination / skin-tone band (Gaussian blur)
 *   - High-frequency texture / grain / pores band (Original - LowFreq)
 * Transfers the clean high-frequency texture from the source while smoothly adapting
 * to the destination's surrounding lighting, shadow, and skin tone via boundary color-delta
 * matching + Gaussian feathered alpha blending!
 */
export function applySeamlessPatchBlend(
  baseCanvas: HTMLCanvasElement,
  targetPoints: SelectionPoint[],
  toImgX: (x: number) => number,
  toImgY: (y: number) => number,
  dxPx: number,
  dyPx: number,
  featherPx: number
): void {
  const cw = baseCanvas.width;
  const ch = baseCanvas.height;
  const bctx = baseCanvas.getContext('2d');
  if (!bctx || targetPoints.length < 3) return;

  // Compute tight bounding box of destination selection in image pixels
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const imgPts = targetPoints.map((p) => {
    const px = toImgX(p.x);
    const py = toImgY(p.y);
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
    return { x: px, y: py };
  });

  const pad = Math.max(16, Math.ceil(featherPx * 2.5) + 12);
  const bx = Math.max(0, Math.floor(minX) - pad);
  const by = Math.max(0, Math.floor(minY) - pad);
  const bw = Math.min(cw - bx, Math.ceil(maxX - minX) + pad * 2);
  const bh = Math.min(ch - by, Math.ceil(maxY - minY) + pad * 2);
  if (bw < 4 || bh < 4) return;

  // 1. Build destination selection mask (sharp core & feathered alpha)
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = bw;
  maskCanvas.height = bh;
  const mctx = maskCanvas.getContext('2d')!;
  const effectiveFeather = Math.max(2, Math.min(48, featherPx > 0 ? featherPx : Math.min(bw, bh) * 0.08));
  mctx.filter = `blur(${effectiveFeather.toFixed(1)}px)`;
  mctx.fillStyle = '#ffffff';
  mctx.beginPath();
  imgPts.forEach((p, i) => {
    if (i === 0) mctx.moveTo(p.x - bx, p.y - by);
    else mctx.lineTo(p.x - bx, p.y - by);
  });
  mctx.closePath();
  mctx.fill();
  mctx.filter = 'none';

  // Ring mask (outside edge minus slightly shrunken inner core) for lighting matching
  const outerRingCanvas = document.createElement('canvas');
  outerRingCanvas.width = bw;
  outerRingCanvas.height = bh;
  const orctx = outerRingCanvas.getContext('2d')!;
  orctx.fillStyle = '#ffffff';
  orctx.beginPath();
  imgPts.forEach((p, i) => {
    if (i === 0) orctx.moveTo(p.x - bx, p.y - by);
    else orctx.lineTo(p.x - bx, p.y - by);
  });
  orctx.closePath();
  orctx.strokeStyle = '#ffffff';
  orctx.lineWidth = Math.max(6, Math.min(20, Math.min(bw, bh) * 0.14));
  orctx.stroke();

  // 2. Capture destination crop & source crop (shifted by dxPx, dyPx)
  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = bw;
  dstCanvas.height = bh;
  const dctx = dstCanvas.getContext('2d')!;
  dctx.drawImage(baseCanvas, bx, by, bw, bh, 0, 0, bw, bh);

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = bw;
  srcCanvas.height = bh;
  const sctx = srcCanvas.getContext('2d')!;
  // Clamp source region safely inside image bounds
  const sx = Math.max(0, Math.min(cw - bw, Math.round(bx + dxPx)));
  const sy = Math.max(0, Math.min(ch - bh, Math.round(by + dyPx)));
  sctx.drawImage(baseCanvas, sx, sy, bw, bh, 0, 0, bw, bh);

  // 3. Low-frequency illumination bands for both source and destination
  const blurRadius = Math.max(6, Math.min(36, Math.min(bw, bh) * 0.18));
  const dstLowCanvas = document.createElement('canvas');
  dstLowCanvas.width = bw;
  dstLowCanvas.height = bh;
  const dlctx = dstLowCanvas.getContext('2d')!;
  dlctx.filter = `blur(${blurRadius.toFixed(1)}px)`;
  dlctx.drawImage(dstCanvas, 0, 0);
  dlctx.filter = 'none';

  const srcLowCanvas = document.createElement('canvas');
  srcLowCanvas.width = bw;
  srcLowCanvas.height = bh;
  const slctx = srcLowCanvas.getContext('2d')!;
  slctx.filter = `blur(${blurRadius.toFixed(1)}px)`;
  slctx.drawImage(srcCanvas, 0, 0);
  slctx.filter = 'none';

  // 4. Compute mean boundary color/luminance delta around the selection perimeter
  const dstData = dctx.getImageData(0, 0, bw, bh);
  const srcData = sctx.getImageData(0, 0, bw, bh);
  const dstLowData = dlctx.getImageData(0, 0, bw, bh).data;
  const srcLowData = slctx.getImageData(0, 0, bw, bh).data;
  const maskData = mctx.getImageData(0, 0, bw, bh).data;
  const ringData = orctx.getImageData(0, 0, bw, bh).data;

  let sumDR = 0;
  let sumDG = 0;
  let sumDB = 0;
  let ringCount = 0;
  for (let i = 0; i < bw * bh * 4; i += 4) {
    if (ringData[i + 3] > 128 && maskData[i + 3] > 10 && maskData[i + 3] < 245) {
      sumDR += dstData.data[i] - srcData.data[i];
      sumDG += dstData.data[i + 1] - srcData.data[i + 1];
      sumDB += dstData.data[i + 2] - srcData.data[i + 2];
      ringCount++;
    }
  }
  const meanDR = ringCount > 0 ? sumDR / ringCount : 0;
  const meanDG = ringCount > 0 ? sumDG / ringCount : 0;
  const meanDB = ringCount > 0 ? sumDB / ringCount : 0;

  // 5. Synthesize Poisson-inspired multi-band result:
  //    blended = (src - srcLow) [clean grain/pores] + mix(dstLow, srcLow + meanDelta) [matched lighting!]
  const outImg = dctx.createImageData(bw, bh);
  const out = outImg.data;
  const dst = dstData.data;
  const src = srcData.data;

  for (let i = 0; i < bw * bh * 4; i += 4) {
    const m = maskData[i + 3] / 255;
    if (m <= 0.002) {
      out[i] = dst[i];
      out[i + 1] = dst[i + 1];
      out[i + 2] = dst[i + 2];
      out[i + 3] = dst[i + 3];
      continue;
    }

    // High-frequency clean texture from source
    const hfR = src[i] - srcLowData[i];
    const hfG = src[i + 1] - srcLowData[i + 1];
    const hfB = src[i + 2] - srcLowData[i + 2];

    // Illumination envelope adapted to destination lighting + boundary tone match
    // Weight favors destination low-frequency envelope (0.72) blended with tone-shifted source low-freq (0.28)
    const baseR = dstLowData[i] * 0.72 + (srcLowData[i] + meanDR) * 0.28;
    const baseG = dstLowData[i + 1] * 0.72 + (srcLowData[i + 1] + meanDG) * 0.28;
    const baseB = dstLowData[i + 2] * 0.72 + (srcLowData[i + 2] + meanDB) * 0.28;

    const patchR = Math.max(0, Math.min(255, baseR + hfR));
    const patchG = Math.max(0, Math.min(255, baseG + hfG));
    const patchB = Math.max(0, Math.min(255, baseB + hfB));

    // Smoothly feather-composite into original destination pixels
    out[i] = Math.round(dst[i] * (1 - m) + patchR * m);
    out[i + 1] = Math.round(dst[i + 1] * (1 - m) + patchG * m);
    out[i + 2] = Math.round(dst[i + 2] * (1 - m) + patchB * m);
    out[i + 3] = dst[i + 3];
  }

  const resCanvas = document.createElement('canvas');
  resCanvas.width = bw;
  resCanvas.height = bh;
  resCanvas.getContext('2d')!.putImageData(outImg, 0, 0);

  bctx.drawImage(resCanvas, bx, by);
}
