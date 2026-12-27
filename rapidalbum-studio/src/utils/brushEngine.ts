import { BrushPresetId, BrushStrokePath } from '../types/album';

export interface BrushPresetMeta {
  id: Exclude<BrushPresetId, 'custom'>;
  name: string;
  hardness: number;
  feather: number;
  spacing: number;
  flow: number;
}

export const BRUSH_PRESETS: BrushPresetMeta[] = [
  { id: 'soft-round', name: 'Soft Round', hardness: 20, feather: 55, spacing: 14, flow: 65 },
  { id: 'hard-round', name: 'Hard Round', hardness: 96, feather: 4, spacing: 12, flow: 100 },
  { id: 'airbrush', name: 'Airbrush', hardness: 0, feather: 90, spacing: 10, flow: 28 },
  { id: 'chalk', name: 'Dry Chalk', hardness: 75, feather: 20, spacing: 22, flow: 75 },
  { id: 'splatter', name: 'Splatter', hardness: 85, feather: 12, spacing: 48, flow: 85 },
  { id: 'cloud', name: 'Soft Cloud', hardness: 10, feather: 75, spacing: 30, flow: 45 },
  { id: 'grunge', name: 'Grunge', hardness: 70, feather: 25, spacing: 34, flow: 70 },
  { id: 'spray', name: 'Spray Grain', hardness: 60, feather: 30, spacing: 26, flow: 55 },
  { id: 'flat', name: 'Calligraphy', hardness: 92, feather: 6, spacing: 8, flow: 100 },
];

// Deterministic PRNG for consistent procedural brush textures across canvas/export
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const proceduralTipCache = new Map<string, HTMLCanvasElement>();
const customImageCache = new Map<string, HTMLImageElement>();
const customTintCache = new Map<string, HTMLCanvasElement>();
const pendingCustomLoads = new Set<string>();
const customLoadListeners = new Set<() => void>();

export function onBrushTipLoaded(cb: () => void): () => void {
  customLoadListeners.add(cb);
  return () => customLoadListeners.delete(cb);
}

function getCustomBrushImage(src: string): HTMLImageElement | null {
  const existing = customImageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) return existing;
  if (!pendingCustomLoads.has(src)) {
    pendingCustomLoads.add(src);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      customImageCache.set(src, img);
      pendingCustomLoads.delete(src);
      customLoadListeners.forEach((cb) => cb());
    };
    img.onerror = () => {
      pendingCustomLoads.delete(src);
    };
    img.src = src;
  }
  return null;
}

function getTintedCustomBrushCanvas(src: string, img: HTMLImageElement, colorHex: string): HTMLCanvasElement {
  const key = `${src}|${colorHex.toLowerCase()}`;
  const cached = customTintCache.get(key);
  if (cached) return cached;
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const w = Math.max(8, Math.round(img.naturalWidth * scale));
  const h = Math.max(8, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = colorHex;
  ctx.fillRect(0, 0, w, h);
  if (customTintCache.size > 48) {
    const firstKey = customTintCache.keys().next().value;
    if (firstKey) customTintCache.delete(firstKey);
  }
  customTintCache.set(key, c);
  return c;
}

/**
 * Generates an alpha-only 128x128 procedural brush tip stamp tinted in `colorHex`.
 */
function getProceduralTipCanvas(
  presetId: Exclude<BrushPresetId, 'custom' | 'soft-round' | 'hard-round' | 'airbrush'>,
  colorHex: string,
  feather: number
): HTMLCanvasElement {
  const fBucket = Math.round(feather / 10) * 10;
  const key = `${presetId}|${colorHex.toLowerCase()}|${fBucket}`;
  const cached = proceduralTipCache.get(key);
  if (cached) return cached;

  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const half = size / 2;

  ctx.fillStyle = colorHex;
  ctx.strokeStyle = colorHex;

  if (presetId === 'chalk') {
    const rng = mulberry32(101);
    for (let i = 0; i < 420; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.sqrt(rng()) * (half * 0.9);
      const px = half + Math.cos(ang) * dist;
      const py = half + Math.sin(ang) * dist;
      const r = 1.5 + rng() * 5.2;
      ctx.globalAlpha = 0.25 + rng() * 0.7;
      ctx.fillRect(px - r * 0.5, py - r * 0.5, r, r * (0.5 + rng() * 0.9));
    }
  } else if (presetId === 'splatter') {
    const rng = mulberry32(202);
    for (let i = 0; i < 42; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.75) * (half * 0.92);
      const r = i < 6 ? 6 + rng() * 14 : 1.2 + rng() * 5.5;
      ctx.globalAlpha = 0.45 + rng() * 0.55;
      ctx.beginPath();
      ctx.arc(half + Math.cos(ang) * dist, half + Math.sin(ang) * dist, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (presetId === 'cloud') {
    const rng = mulberry32(303);
    for (let i = 0; i < 18; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = rng() * (half * 0.48);
      const px = half + Math.cos(ang) * dist;
      const py = half + Math.sin(ang) * dist;
      const r = 18 + rng() * 24;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, colorHex);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.22 + rng() * 0.22;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (presetId === 'grunge') {
    const rng = mulberry32(404);
    for (let i = 0; i < 520; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.65) * (half * 0.95);
      const px = half + Math.cos(ang) * dist;
      const py = half + Math.sin(ang) * dist;
      ctx.globalAlpha = 0.18 + rng() * 0.78;
      const w = 1.5 + rng() * 6;
      const h = 1 + rng() * 4.5;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rng() * Math.PI);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }
  } else if (presetId === 'spray') {
    const rng = mulberry32(505);
    for (let i = 0; i < 650; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = Math.pow(rng(), 0.85) * (half * 0.96);
      const r = 0.8 + rng() * 2.1;
      ctx.globalAlpha = 0.2 + rng() * 0.8 * (1 - dist / half);
      ctx.beginPath();
      ctx.arc(half + Math.cos(ang) * dist, half + Math.sin(ang) * dist, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (presetId === 'flat') {
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-Math.PI / 5);
    ctx.beginPath();
    ctx.ellipse(0, 0, half * 0.88, half * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Apply extra feather softening if requested
  if (fBucket >= 20 && presetId !== 'flat') {
    const soft = document.createElement('canvas');
    soft.width = size;
    soft.height = size;
    const sCtx = soft.getContext('2d')!;
    const blurPx = (fBucket / 100) * 6;
    sCtx.filter = `blur(${blurPx.toFixed(1)}px)`;
    sCtx.drawImage(c, 0, 0);
    sCtx.filter = 'none';
    if (proceduralTipCache.size > 64) {
      const firstKey = proceduralTipCache.keys().next().value;
      if (firstKey) proceduralTipCache.delete(firstKey);
    }
    proceduralTipCache.set(key, soft);
    return soft;
  }

  if (proceduralTipCache.size > 64) {
    const firstKey = proceduralTipCache.keys().next().value;
    if (firstKey) proceduralTipCache.delete(firstKey);
  }
  proceduralTipCache.set(key, c);
  return c;
}

const thumbPreviewCache = new Map<string, string>();
export function generatePresetThumbDataUrl(presetId: Exclude<BrushPresetId, 'custom'>): string {
  const cached = thumbPreviewCache.get(presetId);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 44;
  c.height = 44;
  const ctx = c.getContext('2d')!;
  const meta = BRUSH_PRESETS.find((p) => p.id === presetId) || BRUSH_PRESETS[0];
  renderBrushStrokesToContext(
    ctx,
    [
      {
        id: 'thumb',
        points: [{ x: 22, y: 22 }],
        size: 32,
        opacity: 1,
        hardness: meta.hardness,
        feather: meta.feather,
        flow: 1,
        spacing: meta.spacing,
        color: '#f4f4f5',
        presetId,
      },
    ],
    1,
    1
  );
  const url = c.toDataURL('image/png');
  thumbPreviewCache.set(presetId, url);
  return url;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '#000000').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0');
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ];
}

/**
 * Silky-smooth Photoshop-grade dab brush & destination-out eraser renderer.
 * Supports:
 * - Brush sizes up to 2000px
 * - Real Photoshop Hardness (0..100%) inner core + Feather (0..100%) falloff
 * - Flow & Spacing
 * - Built-in procedural brush presets
 * - Custom PNG brush tips (color-tinted OR original PNG colors as-is!)
 */
export function renderBrushStrokesToContext(
  ctx: CanvasRenderingContext2D,
  strokes: BrushStrokePath[],
  scaleX: number,
  scaleY: number
) {
  const avgScale = (scaleX + scaleY) / 2;

  for (const s of strokes) {
    if (!s.points || s.points.length === 0) continue;

    const diameter = Math.max(1, s.size * avgScale);
    const radius = diameter / 2;
    const preset: BrushPresetId = s.presetId || (s.customBrushSrc ? 'custom' : 'soft-round');

    // Compute real Photoshop Hardness + Feather combined edge profile
    const rawHardness = s.hardness !== undefined ? s.hardness : Math.max(0, 100 - (s.feather ?? 0));
    const featherPct = Math.max(0, Math.min(100, s.feather ?? 0));
    const effectiveHardness = Math.max(0, Math.min(1, (rawHardness / 100) * (1 - featherPct / 135)));
    const flowVal = Math.max(0.05, Math.min(1, s.flow ?? 1));
    const strokeOpacity = Math.max(0.01, Math.min(1, s.opacity ?? 1));

    const spacingPct = Math.max(0.05, Math.min(1.5, (s.spacing ?? (featherPct > 40 ? 14 : 18)) / 100));
    // Clamp step size so giant 2000px brushes stay super smooth & fast
    const step = Math.max(1, diameter * spacingPct);

    const hex = s.isEraser ? '#000000' : s.color || '#000000';
    const [r, g, b] = parseHexRgb(hex);

    // For smooth stroke opacity (like Photoshop: overlapping dabs build up to flow, capped visually)
    const isSoftDab = effectiveHardness < 0.92 || featherPct > 5;
    const dabAlpha = Math.max(
      0.01,
      Math.min(1, strokeOpacity * flowVal * (isSoftDab ? 0.52 : 0.95))
    );

    // Check custom PNG tip first
    let customStamp: CanvasImageSource | null = null;
    let customAspect = 1;
    if (preset === 'custom' && s.customBrushSrc) {
      const img = getCustomBrushImage(s.customBrushSrc);
      if (img) {
        customAspect = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
        if (s.isEraser) {
          customStamp = img;
        } else if (s.useCustomBrushColor !== false) {
          customStamp = getTintedCustomBrushCanvas(s.customBrushSrc, img, hex);
        } else {
          customStamp = img;
        }
      }
    }

    // Procedural preset stamp if applicable
    const procStamp =
      preset !== 'custom' &&
      preset !== 'soft-round' &&
      preset !== 'hard-round' &&
      preset !== 'airbrush'
        ? getProceduralTipCanvas(preset, hex, featherPct)
        : null;

    ctx.save();
    ctx.globalCompositeOperation = s.isEraser ? 'destination-out' : 'source-over';

    const stampDab = (px: number, py: number) => {
      if (customStamp) {
        const dw = customAspect >= 1 ? diameter : diameter * customAspect;
        const dh = customAspect >= 1 ? diameter / customAspect : diameter;
        ctx.globalAlpha = Math.max(0.01, Math.min(1, strokeOpacity * flowVal));
        if (featherPct >= 25 && !s.isEraser) {
          ctx.filter = `blur(${((featherPct / 100) * Math.min(12, radius * 0.08)).toFixed(1)}px)`;
        } else {
          ctx.filter = 'none';
        }
        ctx.drawImage(customStamp, px - dw / 2, py - dh / 2, dw, dh);
        ctx.filter = 'none';
        return;
      }

      if (procStamp) {
        ctx.globalAlpha = Math.max(0.01, Math.min(1, strokeOpacity * flowVal * (preset === 'cloud' ? 0.55 : 0.9)));
        ctx.drawImage(procStamp, px - radius, py - radius, diameter, diameter);
        return;
      }

      // Soft Round / Hard Round / Airbrush radial gradient with REAL Hardness & Feather!
      ctx.globalAlpha = 1;
      if (effectiveHardness >= 0.97 && featherPct <= 2) {
        ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, strokeOpacity * flowVal)})`;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const innerR = radius * effectiveHardness;
        const midR = innerR + (radius - innerR) * 0.5;
        const grad = ctx.createRadialGradient(px, py, Math.max(0, innerR), px, py, radius);
        if (preset === 'airbrush') {
          grad.addColorStop(0, `rgba(${r},${g},${b},${dabAlpha * 0.7})`);
          grad.addColorStop(0.35, `rgba(${r},${g},${b},${dabAlpha * 0.42})`);
          grad.addColorStop(0.7, `rgba(${r},${g},${b},${dabAlpha * 0.12})`);
          grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        } else {
          grad.addColorStop(0, `rgba(${r},${g},${b},${dabAlpha})`);
          grad.addColorStop(Math.min(0.95, midR / radius), `rgba(${r},${g},${b},${dabAlpha * 0.5})`);
          grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (s.points.length === 1) {
      stampDab(s.points[0].x * scaleX, s.points[0].y * scaleY);
    } else {
      for (let i = 0; i < s.points.length - 1; i++) {
        const x1 = s.points[i].x * scaleX;
        const y1 = s.points[i].y * scaleY;
        const x2 = s.points[i + 1].x * scaleX;
        const y2 = s.points[i + 1].y * scaleY;
        const dist = Math.hypot(x2 - x1, y2 - y1);
        const steps = Math.max(1, Math.ceil(dist / step));
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          stampDab(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t);
        }
      }
    }

    ctx.restore();
  }
}

/**
 * Computes tight pixel bounding box of drawn brush strokes so an image clipped
 * above a brushed layer fits the exact painted area!
 */
export function computeBrushLayerBounds(
  strokes: BrushStrokePath[],
  workWidth: number,
  workHeight: number
): { x: number; y: number; width: number; height: number } {
  const nonEraser = strokes.filter((s) => !s.isEraser && s.points.length > 0);
  if (nonEraser.length === 0) {
    return { x: 0, y: 0, width: workWidth, height: workHeight };
  }
  const scale = Math.min(1, 900 / Math.max(workWidth, workHeight, 1));
  const cw = Math.max(2, Math.round(workWidth * scale));
  const ch = Math.max(2, Math.round(workHeight * scale));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  if (!ctx) return { x: 0, y: 0, width: workWidth, height: workHeight };
  renderBrushStrokesToContext(ctx, strokes, scale, scale);
  const data = ctx.getImageData(0, 0, cw, ch).data;
  let minX = cw;
  let minY = ch;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (data[(y * cw + x) * 4 + 3] > 6) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, width: workWidth, height: workHeight };
  }
  const pad = 4;
  const x = Math.max(0, Math.floor(minX / scale) - pad);
  const y = Math.max(0, Math.floor(minY / scale) - pad);
  const right = Math.min(workWidth, Math.ceil((maxX + 1) / scale) + pad);
  const bottom = Math.min(workHeight, Math.ceil((maxY + 1) / scale) + pad);
  return {
    x,
    y,
    width: Math.max(16, right - x),
    height: Math.max(16, bottom - y),
  };
}
