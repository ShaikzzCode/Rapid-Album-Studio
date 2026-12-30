import {
  AlbumLayer,
  AlbumSheet,
  PhotoItem,
  PsdTemplateItem,
  SheetSpec,
  StudioAsset,
} from '../types/album';
import { createBaseBackgroundLayer, DEFAULT_LAYER_STYLE } from '../data/demoLibrary';
import { buildLayoutClipBoxes } from './layoutBuilder';
import { loadLayoutPsdAsLayers } from './psdEngine';

export const ALLOWED_BUILDER_COUNTS = [1, 4, 5, 6, 7, 8, 9] as const;
export type AllowedBuilderCount = (typeof ALLOWED_BUILDER_COUNTS)[number];

export type AutoPhotoTag = 'big' | 'portrait' | 'landscape';

const BIG_HALF_RE = /(big|half)/i;

export function classifyAutoPhoto(photo: PhotoItem): AutoPhotoTag {
  if (BIG_HALF_RE.test(photo.name)) return 'big';
  if (photo.height > photo.width || photo.isPortrait) return 'portrait';
  return 'landscape';
}

export interface AutoSideLayoutOption {
  kind: 'builder' | 'loaded';
  id: string;
  label: string;
  slotCount: number;
  builderCount?: AllowedBuilderCount;
  rounded?: boolean;
  stroke?: boolean;
  templateId?: string;
  portraitCount?: number;
  landscapeCount?: number;
}

export interface AutoSidePlan {
  layout: AutoSideLayoutOption;
  photos: PhotoItem[];
}

export interface AutoSheetPlan {
  id: string;
  sheetNumber: number;
  title: string;
  left: AutoSidePlan;
  right: AutoSidePlan;
  backgroundAssetId?: string;
  backgroundName?: string;
}

export function buildSpecFromSize(
  widthInches: number,
  heightInches: number,
  dpi: number
): SheetSpec {
  const w = Math.max(4, Math.min(120, Number(widthInches) || 36));
  const h = Math.max(4, Math.min(80, Number(heightInches) || 12));
  const d = Math.max(72, Math.min(600, Math.round(Number(dpi) || 300)));
  const workWidth = 1200;
  const workHeight = Math.max(200, Math.round((workWidth * h) / w));
  return {
    id: `auto-${w}x${h}-${d}`,
    label: `${w}×${h} in @ ${d} DPI`,
    widthInches: w,
    heightInches: h,
    dpi: d,
    workWidth,
    workHeight,
  };
}

export function getAvailableSideLayouts(
  loadedLayouts: PsdTemplateItem[]
): AutoSideLayoutOption[] {
  const builderOptions: AutoSideLayoutOption[] = ALLOWED_BUILDER_COUNTS.map((count) => ({
    kind: 'builder',
    id: `builder-${count}`,
    label: count === 1 ? 'Builder 1 (Big Single Box)' : `Builder ${count} Boxes`,
    slotCount: count,
    builderCount: count,
  }));

  const loadedOptions: AutoSideLayoutOption[] = loadedLayouts
    .filter((tpl) => tpl.totalSlots > 0)
    .map((tpl) => ({
      kind: 'loaded',
      id: `loaded-${tpl.id}`,
      label: `Layout: ${tpl.name.replace(/\.psd$/i, '')} (${tpl.portraitCount}P/${tpl.landscapeCount}L)`,
      slotCount: tpl.totalSlots,
      templateId: tpl.id,
      portraitCount: tpl.portraitCount,
      landscapeCount: tpl.landscapeCount,
    }));

  return [...builderOptions, ...loadedOptions];
}

function makeBuilderOption(count: AllowedBuilderCount): AutoSideLayoutOption {
  return {
    kind: 'builder',
    id: `builder-${count}`,
    label: count === 1 ? 'Builder 1 (Big Single Box)' : `Builder ${count} Boxes`,
    slotCount: count,
    builderCount: count,
    rounded: Math.random() < 0.55,
    stroke: Math.random() < 0.65,
  };
}

function pickNearestAllowedBuilderCount(targetCount: number): AllowedBuilderCount {
  if (targetCount <= 1) return 1;
  // STRICT RULE: Never return 2 or 3! Map 2->4 or 1, 3->4.
  if (targetCount === 2 || targetCount === 3) return 4;
  if (targetCount >= 9) return 9;
  return targetCount as AllowedBuilderCount;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickBestSideLayout(
  sidePhotos: PhotoItem[],
  loadedLayouts: PsdTemplateItem[],
  forceBigSingle: boolean
): AutoSideLayoutOption {
  if (forceBigSingle) {
    return {
      kind: 'builder',
      id: 'builder-1',
      label: 'Builder 1 (Big Single Box)',
      slotCount: 1,
      builderCount: 1,
      rounded: Math.random() < 0.4,
      stroke: Math.random() < 0.6,
    };
  }

  const count = Math.max(1, sidePhotos.length);
  const pCount = sidePhotos.filter((p) => classifyAutoPhoto(p) === 'portrait').length;
  const lCount = sidePhotos.length - pCount;

  // Check if any user-loaded layouts match count and orientation closely
  const matchingLoaded = loadedLayouts.filter((tpl) => {
    if (tpl.totalSlots !== count) return false;
    const pDiff = Math.abs(tpl.portraitCount - pCount);
    const lDiff = Math.abs(tpl.landscapeCount - lCount);
    return pDiff <= 1 && lDiff <= 1;
  });

  if (matchingLoaded.length > 0 && Math.random() < 0.55) {
    const chosen = matchingLoaded[Math.floor(Math.random() * matchingLoaded.length)];
    return {
      kind: 'loaded',
      id: `loaded-${chosen.id}`,
      label: `Layout: ${chosen.name.replace(/\.psd$/i, '')} (${chosen.portraitCount}P/${chosen.landscapeCount}L)`,
      slotCount: chosen.totalSlots,
      templateId: chosen.id,
      portraitCount: chosen.portraitCount,
      landscapeCount: chosen.landscapeCount,
    };
  }

  const nearestCount = pickNearestAllowedBuilderCount(count);
  return makeBuilderOption(nearestCount);
}

/**
 * Generates dynamic, varied photo counts per side (never uniform boring counts!)
 * while strictly keeping total assigned === normalPhotos.length when possible.
 */
function buildDynamicSideCapacities(totalPhotos: number, openSideCount: number): number[] {
  if (openSideCount <= 0) return [];
  if (totalPhotos <= 0) return new Array(openSideCount).fill(0);

  const caps = new Array(openSideCount).fill(0);
  // Dynamic natural distribution across open sides (favoring 1, 4, 5, 6, 7, 8, 9 — never 2 or 3!)
  const avg = totalPhotos / openSideCount;
  const pool =
    avg >= 5.5
      ? [4, 5, 6, 7, 8, 9]
      : avg >= 3.2
      ? [1, 4, 4, 5, 6, 7]
      : [1, 1, 4, 4, 5];

  let remaining = totalPhotos;
  for (let i = 0; i < openSideCount; i++) {
    if (remaining <= 0) {
      caps[i] = 0;
      continue;
    }
    const sidesLeft = openSideCount - i;
    if (sidesLeft === 1) {
      caps[i] = remaining;
      remaining = 0;
      break;
    }
    // Keep average balanced while introducing real-designer variety
    const targetForNow = remaining / sidesLeft;
    const candidates = pool.filter((v) => v <= Math.max(1, remaining - (sidesLeft - 1) * 1));
    let pick: number;
    if (candidates.length === 0) {
      pick = Math.min(remaining, 1);
    } else {
      // Softly bias around targetForNow while permitting natural +/- 2 variety
      const near = candidates.filter((v) => Math.abs(v - targetForNow) <= 3);
      const src = near.length > 0 ? near : candidates;
      pick = src[Math.floor(Math.random() * src.length)];
    }
    caps[i] = pick;
    remaining -= pick;
  }

  // Shuffle order so larger/smaller spreads mix dynamically across the album
  return shuffleArray(caps);
}

export function buildSmartAlbumPlan(params: {
  photos: PhotoItem[];
  sheetCount: number;
  loadedLayouts: PsdTemplateItem[];
  backgroundAssets: StudioAsset[];
}): AutoSheetPlan[] {
  const safeSheetCount = Math.max(1, Math.min(200, Math.round(params.sheetCount) || 1));
  const { loadedLayouts, backgroundAssets } = params;

  const bigPhotos = shuffleArray(params.photos.filter((p) => classifyAutoPhoto(p) === 'big'));
  const normalPhotos = shuffleArray(params.photos.filter((p) => classifyAutoPhoto(p) !== 'big'));

  // Build empty sheet shells
  const sheets: AutoSheetPlan[] = [];
  for (let i = 0; i < safeSheetCount; i++) {
    const bgPool = backgroundAssets.length > 0 ? backgroundAssets : [];
    const bgPick = bgPool.length > 0 ? bgPool[Math.floor(Math.random() * bgPool.length)] : undefined;
    sheets.push({
      id: `auto-sheet-plan-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      sheetNumber: i + 1,
      title: `Sheet ${String(i + 1).padStart(2, '0')}`,
      left: { layout: makeBuilderOption(4), photos: [] },
      right: { layout: makeBuilderOption(4), photos: [] },
      backgroundAssetId: bgPick?.id,
      backgroundName: bgPick?.name,
    });
  }

  // Reserve one whole side (Left or Right, alternating/random) for each Big/Half photo
  const reservedSides = new Set<string>();
  const sheetOrderForBig = shuffleArray(Array.from({ length: safeSheetCount }, (_, i) => i));
  let bigCursor = 0;

  // Pass 1: maximum 1 Big photo per sheet first so highlights are spread gracefully across the album
  for (let pass = 0; pass < 2 && bigCursor < bigPhotos.length; pass++) {
    for (const sIdx of sheetOrderForBig) {
      if (bigCursor >= bigPhotos.length) break;
      const side: 'left' | 'right' =
        pass === 0
          ? Math.random() < 0.5
            ? 'left'
            : 'right'
          : !reservedSides.has(`${sIdx}:left`)
          ? 'left'
          : 'right';
      const key = `${sIdx}:${side}`;
      if (reservedSides.has(key)) continue;
      reservedSides.add(key);
      const photo = bigPhotos[bigCursor++];
      sheets[sIdx][side] = {
        layout: pickBestSideLayout([photo], loadedLayouts, true),
        photos: [photo],
      };
    }
  }

  // Gather all open (non-Big) sides
  const openSides: Array<{ sheetIndex: number; side: 'left' | 'right' }> = [];
  for (let i = 0; i < safeSheetCount; i++) {
    if (!reservedSides.has(`${i}:left`)) openSides.push({ sheetIndex: i, side: 'left' });
    if (!reservedSides.has(`${i}:right`)) openSides.push({ sheetIndex: i, side: 'right' });
  }

  // Distribute normal photos across open sides dynamically
  const capacities = buildDynamicSideCapacities(normalPhotos.length, openSides.length);
  let photoCursor = 0;
  for (let i = 0; i < openSides.length; i++) {
    const { sheetIndex, side } = openSides[i];
    const cap = capacities[i] || 0;
    const slice = normalPhotos.slice(photoCursor, photoCursor + cap);
    photoCursor += slice.length;
    sheets[sheetIndex][side] = {
      layout: pickBestSideLayout(slice, loadedLayouts, false),
      photos: slice,
    };
  }

  // If any normal photos remain (e.g. every side was reserved for big photos), append cleanly to last sheet
  if (photoCursor < normalPhotos.length) {
    const leftovers = normalPhotos.slice(photoCursor);
    sheets[sheets.length - 1].right.photos.push(...leftovers);
  }

  return sheets;
}

export function summarizeSidePhotos(photos: PhotoItem[]): string {
  if (photos.length === 0) return 'Empty (0)';
  const big = photos.filter((p) => classifyAutoPhoto(p) === 'big').length;
  if (big === 1 && photos.length === 1) return '1 Big Photo';
  const p = photos.filter((ph) => classifyAutoPhoto(ph) === 'portrait').length;
  const l = photos.filter((ph) => classifyAutoPhoto(ph) === 'landscape').length;
  const parts: string[] = [];
  if (big > 0) parts.push(`${big} Big`);
  if (p > 0) parts.push(`${p}P`);
  if (l > 0) parts.push(`${l}L`);
  return `${photos.length} Photo${photos.length === 1 ? '' : 's'} (${parts.join(', ')})`;
}

/**
 * Places a non-destructive Aspect-Fill (Cover) clipping mask photo layer directly above targetBox.
 */
function buildClippedPhotoLayerAboveBox(
  box: AlbumLayer,
  photo: PhotoItem,
  sideLabel: 'Left' | 'Right',
  asSmartObject: boolean,
  uniqueSeed: string
): AlbumLayer {
  const pw = Math.max(1, photo.width || 1200);
  const ph = Math.max(1, photo.height || 800);
  const bw = Math.max(1, box.width);
  const bh = Math.max(1, box.height);
  const coverScale = Math.max(bw / pw, bh / ph);
  const fitW = Math.round(pw * coverScale);
  const fitH = Math.round(ph * coverScale);
  const fitX = Math.round(box.x + (bw - fitW) / 2);
  const fitY = Math.round(box.y + (bh - fitH) / 2);

  return {
    id: `auto-img-${uniqueSeed}-${Math.random().toString(36).slice(2, 6)}`,
    name: photo.name,
    type: 'image',
    x: fitX,
    y: fitY,
    width: fitW,
    height: fitH,
    ...DEFAULT_LAYER_STYLE,
    rotation: box.rotation || 0,
    isClippingMask: true,
    imageSrc: photo.src,
    sourcePhotoId: photo.id,
    naturalWidth: pw,
    naturalHeight: ph,
    isSmartObject: asSmartObject,
    imageCrop: { scale: 1, panX: 0, panY: 0, fitMode: 'cover' },
    psdGroupPath: box.psdGroupPath ? [...box.psdGroupPath] : [sideLabel],
  };
}

function matchPhotosToBoxes(boxes: AlbumLayer[], photos: PhotoItem[]): Array<[AlbumLayer, PhotoItem]> {
  const remainingPhotos = [...photos];
  const pairs: Array<[AlbumLayer, PhotoItem]> = [];

  for (const box of boxes) {
    if (remainingPhotos.length === 0) break;
    const boxIsPortrait = box.height > box.width * 1.04;
    const matchIdx = remainingPhotos.findIndex((p) => {
      const tag = classifyAutoPhoto(p);
      if (tag === 'big') return boxes.length === 1;
      return (tag === 'portrait') === boxIsPortrait;
    });
    const chosenIdx = matchIdx !== -1 ? matchIdx : 0;
    const [photo] = remainingPhotos.splice(chosenIdx, 1);
    pairs.push([box, photo]);
  }

  return pairs;
}

export async function materializeSideLayers(
  side: 'left' | 'right',
  sidePlan: AutoSidePlan,
  spec: SheetSpec,
  loadedLayouts: PsdTemplateItem[],
  asSmartObject: boolean
): Promise<AlbumLayer[]> {
  const sideLabel: 'Left' | 'Right' = side === 'left' ? 'Left' : 'Right';
  const layout = sidePlan.layout;
  let baseLayers: AlbumLayer[] = [];

  if (layout.kind === 'loaded' && layout.templateId) {
    const tpl = loadedLayouts.find((t) => t.id === layout.templateId);
    if (tpl) {
      try {
        baseLayers = await loadLayoutPsdAsLayers(tpl, spec.workWidth, spec.workHeight, side);
      } catch {
        baseLayers = [];
      }
    }
  }

  // Fallback or Builder preset (STRICTLY never 2 or 3!)
  if (baseLayers.length === 0) {
    const safeCount: AllowedBuilderCount =
      layout.builderCount && ALLOWED_BUILDER_COUNTS.includes(layout.builderCount)
        ? layout.builderCount
        : pickNearestAllowedBuilderCount(sidePlan.photos.length || 4);
    const rounded = typeof layout.rounded === 'boolean' ? layout.rounded : Math.random() < 0.55;
    const stroke = typeof layout.stroke === 'boolean' ? layout.stroke : Math.random() < 0.65;
    baseLayers = buildLayoutClipBoxes(safeCount, side, { rounded, stroke }, spec);
  }

  // Find clip boxes in stack order and clip photos via non-destructive Clipping Mask layers
  const clipBoxes = baseLayers.filter((l) => l.type === 'clip_box' || l.isShapeLayer);
  const pairs = matchPhotosToBoxes(clipBoxes, sidePlan.photos);
  const clipMap = new Map<string, PhotoItem>();
  for (const [box, photo] of pairs) {
    clipMap.set(box.id, photo);
  }

  const finalLayers: AlbumLayer[] = [];
  for (let i = 0; i < baseLayers.length; i++) {
    const layer = baseLayers[i];
    finalLayers.push(layer);
    const matchedPhoto = clipMap.get(layer.id);
    if (matchedPhoto) {
      finalLayers.push(
        buildClippedPhotoLayerAboveBox(
          layer,
          matchedPhoto,
          sideLabel,
          asSmartObject,
          `${side}-${i}-${Date.now()}`
        )
      );
    }
  }

  return finalLayers;
}

export async function materializeSheetFromPlan(
  plan: AutoSheetPlan,
  spec: SheetSpec,
  loadedLayouts: PsdTemplateItem[],
  backgroundAssets: StudioAsset[],
  asSmartObject: boolean
): Promise<AlbumSheet> {
  let baseLayer = createBaseBackgroundLayer(spec.workWidth, spec.workHeight, '#ffffff');
  if (plan.backgroundAssetId) {
    const bgAsset = backgroundAssets.find((a) => a.id === plan.backgroundAssetId);
    if (bgAsset) {
      baseLayer = {
        ...baseLayer,
        name: `Background — ${bgAsset.name}`,
        bgColor: bgAsset.bgColor || '#ffffff',
        bgGradient: bgAsset.bgGradient,
        bgImageSrc: bgAsset.isLocal ? bgAsset.src : undefined,
        bgModified: true,
      };
    }
  }

  const [leftLayers, rightLayers] = await Promise.all([
    materializeSideLayers('left', plan.left, spec, loadedLayouts, asSmartObject),
    materializeSideLayers('right', plan.right, spec, loadedLayouts, asSmartObject),
  ]);

  return {
    id: `sheet-auto-${plan.sheetNumber}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: plan.title,
    spec: { ...spec },
    layers: [baseLayer, ...leftLayers, ...rightLayers],
    guides: [],
    isDirty: false,
  };
}
