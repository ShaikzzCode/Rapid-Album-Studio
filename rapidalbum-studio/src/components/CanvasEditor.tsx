import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileImage,
  FlipHorizontal,
  FolderOpen,
  Maximize2,
  Move,
  RotateCcw,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  AlbumLayer,
  AlbumSheet,
  BrushSettings,
  BrushStrokePath,
  GuideLine,
  MaskShape,
  PhotoItem,
  StudioAsset,
  ToolMode,
} from '../types/album';
import { computeFittedImageRect, renderBrushStrokesToContext } from '../utils/psdEngine';
import { onBrushTipLoaded } from '../utils/brushEngine';

export interface OpenDocTab {
  id: string;
  title: string;
  isEmpty?: boolean;
}

interface CanvasEditorProps {
  sheet: AlbumSheet;
  openDocs: OpenDocTab[];
  activeDocId: string;
  hasPsdContent: boolean;
  tool: ToolMode;
  brushSettings: BrushSettings;
  zoomMode: 'fit' | 'custom';
  zoomPercent: number;
  selectedLayerIds: string[];
  selectedClipTarget: 'slot' | 'photo';
  cropEditLayerId: string | null;
  showGuides: boolean;
  showRulers: boolean;
  onSwitchDoc: (id: string) => void;
  onCloseDoc: (id: string) => void;
  onSelectLayer: (id: string | null, mode?: 'single' | 'toggle') => void;
  onEnterCropEdit: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<AlbumLayer>, commitHistory?: boolean) => void;
  onMoveLayersBatch: (moves: Array<{ id: string; x: number; y: number }>, commitHistory?: boolean) => void;
  onCommitHistory: () => void;
  onAddBrushStroke: (stroke: BrushStrokePath) => void;
  onAddMaskBrushStroke: (layerId: string, stroke: BrushStrokePath, target?: 'slot' | 'photo') => void;
  onOpenBrushPopup: (x: number, y: number) => void;
  onAddGuide: (orientation: 'v' | 'h', position: number) => void;
  onUpdateGuide: (id: string, position: number) => void;
  onRemoveGuide: (id: string) => void;
  onOpenContextMenu: (x: number, y: number, layerId: string, stackedIds: string[]) => void;
  onDropPhotoOnSlot: (slotId: string, photoId: string) => void;
  onDropPhotoOnBrushLayer: (brushLayerId: string, photoId: string) => void;
  onDropPhotoNewLayer: (photoId: string, x: number, y: number) => void;
  onDropExternalImage: (src: string, name: string, x: number, y: number) => void;
  onDropAssetOnCanvas: (asset: StudioAsset, x: number, y: number, targetLayerId?: string | null) => void;
  onDropExternalPsd: (files: File[]) => void;
  onOpenPsdFolder: () => void;
  onOpenPhotosFolder: () => void;
  onZoomStep: (delta: number) => void;
  onZoomAt: (nextPercent: number) => void;
  photosById: Map<string, PhotoItem>;
  assetsById: Map<string, StudioAsset>;
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface InteractionState {
  mode: 'move' | 'resize' | 'rotate' | 'pan_inner';
  layerId: string;
  handle?: HandleDir;
  startClientX: number;
  startClientY: number;
  origLayer: AlbumLayer;
  origLayersMap?: Map<string, { x: number; y: number }>;
  centerScreenX?: number;
  centerScreenY?: number;
  startAngle?: number;
  changed?: boolean;
}

function shallowCloneLayer(layer: AlbumLayer): AlbumLayer {
  return {
    ...layer,
    stroke: { ...layer.stroke },
    shadow: { ...layer.shadow },
    clippedPhoto: layer.clippedPhoto ? { ...layer.clippedPhoto } : layer.clippedPhoto,
  };
}

function hexToRgba(hex: string | undefined, alpha: number): string {
  const clean = (hex || '#000000').replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '0', 16) || 0;
  const g = parseInt(clean.slice(2, 4) || '0', 16) || 0;
  const b = parseInt(clean.slice(4, 6) || '0', 16) || 0;
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

function maskCssStyle(
  maskShape: MaskShape,
  cornerRadius = 0,
  maskUrl?: string
): React.CSSProperties {
  if (maskUrl) {
    return {
      WebkitMaskImage: `url(${maskUrl})`,
      maskImage: `url(${maskUrl})`,
      WebkitMaskSize: '100% 100%',
      maskSize: '100% 100%',
      WebkitMaskRepeat: 'no-repeat',
      maskRepeat: 'no-repeat',
    };
  }
  const radStyle: React.CSSProperties = cornerRadius > 0 ? { borderRadius: cornerRadius } : {};
  switch (maskShape) {
    case 'rounded':
      return { borderRadius: cornerRadius > 0 ? cornerRadius : '10%' };
    case 'arch':
      return { borderRadius: '9999px 9999px 0 0' };
    case 'oval':
      return { borderRadius: '50%' };
    case 'diamond':
      return { clipPath: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)' };
    case 'soft_edges':
      return {
        ...radStyle,
        WebkitMaskImage: 'radial-gradient(ellipse at center, #000 54%, transparent 100%)',
        maskImage: 'radial-gradient(ellipse at center, #000 54%, transparent 100%)',
      };
    default:
      return radStyle;
  }
}

function hueSatToCssFilter(hs?: AlbumLayer['hueSat']): string | undefined {
  if (!hs) return undefined;
  if (!hs.hue && !hs.saturation && !hs.lightness && !hs.colorize) return undefined;
  if (hs.colorize) {
    return `grayscale(100%) sepia(100%) hue-rotate(${hs.hue - 38}deg) saturate(${Math.max(
      0,
      100 + hs.saturation * 2.5
    )}%) brightness(${Math.max(0, 100 + hs.lightness)}%)`;
  }
  return `hue-rotate(${hs.hue}deg) saturate(${Math.max(
    0,
    100 + hs.saturation
  )}%) brightness(${Math.max(0, 100 + hs.lightness)}%)`;
}

/**
 * Memoized Photoshop-grade Brush/Eraser Layer Canvas.
 * Uses radial-gradient dabs + destination-out compositing — ZERO rectangular blur boxes!
 */
const BrushLayerCanvas: React.FC<{
  strokes: BrushStrokePath[];
  width: number;
  height: number;
  opacity?: number;
  blendMode?: React.CSSProperties['mixBlendMode'];
  tipTick?: number;
}> = React.memo(({ strokes, width, height, opacity = 1, blendMode = 'normal', tipTick = 0 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (strokes.length > 0) {
      renderBrushStrokesToContext(ctx, strokes, 1, 1);
    }
  }, [strokes, width, height, tipTick]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="absolute inset-0 w-full h-full pointer-events-none"
      style={{ opacity, mixBlendMode: blendMode }}
    />
  );
});

/**
 * Renders a normal image layer composited directly with its brush/eraser strokes
 * so brushing paints onto the layer and erasing truly removes pixels!
 */
const BrushableImageCanvas: React.FC<{
  src: string;
  strokes: BrushStrokePath[];
  width: number;
  height: number;
  tipTick?: number;
}> = React.memo(({ src, strokes, width, height, tipTick = 0 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgLoaded, setImgLoaded] = useState(0);

  useEffect(() => {
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!active) return;
      imgRef.current = img;
      setImgLoaded((n) => n + 1);
    };
    img.src = src;
    return () => {
      active = false;
    };
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cw = Math.max(2, Math.round(width));
    const ch = Math.max(2, Math.round(height));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);
    const img = imgRef.current;
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const r = computeFittedImageRect(img.naturalWidth, img.naturalHeight, cw, ch, 'contain');
      ctx.drawImage(img, r.offsetX, r.offsetY, r.drawW, r.drawH);
    }
    if (strokes.length > 0) {
      renderBrushStrokesToContext(ctx, strokes, 1, 1);
    }
  }, [src, strokes, width, height, imgLoaded, tipTick]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full pointer-events-none block"
    />
  );
});

/**
 * Generates an alpha CSS mask DataURL from a Brush layer's painted strokes
 * so any layer clipped directly above it follows the exact painted/erased silhouette!
 */
function buildBrushSilhouetteMaskUrl(
  width: number,
  height: number,
  strokes: BrushStrokePath[]
): string | null {
  if (width <= 0 || height <= 0 || strokes.length === 0) return null;
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const cw = Math.max(2, Math.round(width * scale));
  const ch = Math.max(2, Math.round(height * scale));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  renderBrushStrokesToContext(ctx, strokes, scale, scale);
  return c.toDataURL('image/png');
}

const BrushSilhouetteClipWrapper: React.FC<{
  strokes: BrushStrokePath[];
  workWidth: number;
  workHeight: number;
  tipTick: number;
  children: React.ReactNode;
}> = React.memo(({ strokes, workWidth, workHeight, tipTick, children }) => {
  const maskUrl = useMemo(
    () => buildBrushSilhouetteMaskUrl(workWidth, workHeight, strokes),
    [workWidth, workHeight, strokes, tipTick]
  );
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        ...(maskUrl
          ? {
              WebkitMaskImage: `url(${maskUrl})`,
              maskImage: `url(${maskUrl})`,
              WebkitMaskSize: '100% 100%',
              maskSize: '100% 100%',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
            }
          : {}),
      }}
    >
      {children}
    </div>
  );
});

/**
 * Independent mask shell specifically for a clipped photo inside a clip_box,
 * so Alt+Mask hides ONLY the photo while the box/shape underneath stays 100% visible!
 */
const PhotoMaskedImg: React.FC<{
  layer: AlbumLayer;
  cp: NonNullable<AlbumLayer['clippedPhoto']>;
  fitted: ReturnType<typeof computeFittedImageRect>;
  tipTick: number;
}> = React.memo(({ layer, cp, fitted, tipTick }) => {
  const pm = layer.photoMask;
  const maskUrl = useMemo(() => {
    if (!pm?.enabled) return null;
    return buildLayerMaskDataUrl(
      layer.width,
      layer.height,
      Boolean(pm.inverted),
      pm.strokes || []
    );
  }, [pm?.enabled, pm?.inverted, pm?.strokes, layer.width, layer.height, tipTick]);

  const photoMaskCss: React.CSSProperties | undefined = maskUrl
    ? {
        WebkitMaskImage: `url(${maskUrl})`,
        maskImage: `url(${maskUrl})`,
        WebkitMaskSize: '100% 100%',
        maskSize: '100% 100%',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
      }
    : undefined;

  return (
    <div className="absolute inset-0 pointer-events-none" style={photoMaskCss}>
      <img
        src={cp.src}
        alt={cp.photoName}
        draggable={false}
        decoding="async"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute max-w-none"
        style={{
          width: fitted.drawW,
          height: fitted.drawH,
          left: fitted.offsetX,
          top: fitted.offsetY,
          transform: `scale(${cp.flipX ? -1 : 1}, ${cp.flipY ? -1 : 1})`,
        }}
      />
    </div>
  );
});

/**
 * Generates a real feathered alpha mask DataURL from layer.hasLayerMask,
 * layer.layerMaskInverted (Alt+Mask Hide-All black mask), and maskBrushStrokes.
 * Cached in React memo state — moving/zooming never recomputes!
 */
function buildLayerMaskDataUrl(
  width: number,
  height: number,
  inverted: boolean,
  strokes: BrushStrokePath[]
): string | null {
  if (width <= 0 || height <= 0) return null;
  const maxDim = 900;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  const cw = Math.max(1, Math.round(width * scale));
  const ch = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = inverted ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  if (strokes.length > 0) {
    renderBrushStrokesToContext(ctx, strokes, scale, scale);
  }
  const img = ctx.getImageData(0, 0, cw, ch);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = 255;
    d[i + 1] = 255;
    d[i + 2] = 255;
    d[i + 3] = lum;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Wrapper that computes and caches a feathered Photoshop Layer Mask CSS maskImage
 * for a single layer (supports both Reveal-All White and Alt+Mask Hide-All Black).
 */
const MaskedLayerShell: React.FC<{
  layer: AlbumLayer;
  children: (maskCss: React.CSSProperties | undefined) => React.ReactNode;
}> = React.memo(({ layer, children }) => {
  const maskUrl = useMemo(() => {
    if (!layer.hasLayerMask || layer.type === 'background') return null;
    return buildLayerMaskDataUrl(
      layer.width,
      layer.height,
      Boolean(layer.layerMaskInverted),
      layer.maskBrushStrokes || []
    );
  }, [
    layer.hasLayerMask,
    layer.layerMaskInverted,
    layer.maskBrushStrokes,
    layer.width,
    layer.height,
    layer.type,
  ]);

  const maskCss: React.CSSProperties | undefined = maskUrl
    ? {
        WebkitMaskImage: `url(${maskUrl})`,
        maskImage: `url(${maskUrl})`,
        WebkitMaskSize: '100% 100%',
        maskSize: '100% 100%',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
      }
    : undefined;

  return <>{children(maskCss)}</>;
});

/** Zero-shift stroke border overlay honoring Inside | Outside | Center + mask shape */
function renderZeroShiftStrokeOverlay(layer: AlbumLayer): React.ReactNode {
  if (!layer.stroke.enabled || layer.stroke.width <= 0 || layer.maskUrl) return null;
  const w = layer.stroke.width;
  const color = layer.stroke.color;
  const pos = layer.stroke.position || 'inside';

  if (layer.maskShape === 'diamond') {
    const swPct = Math.max(0.5, (w / Math.max(1, Math.min(layer.width, layer.height))) * 100);
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
      >
        <polygon
          points="50,0 100,50 50,100 0,50"
          fill="none"
          stroke={color}
          strokeWidth={pos === 'center' ? swPct : swPct * 1.4}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }

  const insetVal = pos === 'outside' ? -w : pos === 'center' ? -(w / 2) : 0;
  let borderRadius: string | number | undefined;
  switch (layer.maskShape) {
    case 'rounded': {
      const base = layer.cornerRadius > 0 ? layer.cornerRadius : 24;
      borderRadius = pos === 'outside' ? base + w : pos === 'center' ? base + w / 2 : base;
      break;
    }
    case 'arch':
      borderRadius = '9999px 9999px 0 0';
      break;
    case 'oval':
      borderRadius = '50%';
      break;
    default:
      if (layer.cornerRadius > 0) {
        borderRadius =
          pos === 'outside'
            ? layer.cornerRadius + w
            : pos === 'center'
            ? layer.cornerRadius + w / 2
            : layer.cornerRadius;
      }
      break;
  }

  return (
    <div
      className="pointer-events-none absolute box-border"
      style={{
        left: insetVal,
        top: insetVal,
        right: insetVal,
        bottom: insetVal,
        borderWidth: w,
        borderStyle: 'solid',
        borderColor: color,
        borderRadius,
      }}
    />
  );
}

/** Tight multi-angle drop-shadow contour for custom irregular PNG mask borders */
function buildMaskStrokeFilter(layer: AlbumLayer): string | undefined {
  if (!layer.stroke.enabled || layer.stroke.width <= 0 || !layer.maskUrl) return undefined;
  const r = Math.max(1, Math.min(8, Math.round(layer.stroke.width * 0.65)));
  const c = layer.stroke.color;
  return `drop-shadow(${r}px 0 0 ${c}) drop-shadow(-${r}px 0 0 ${c}) drop-shadow(0 ${r}px 0 ${c}) drop-shadow(0 -${r}px 0 ${c})`;
}

/** Check whether logical point (lx, ly) hits near any painted brush stroke */
function hitTestBrushLayer(layer: AlbumLayer, lx: number, ly: number): boolean {
  if (layer.type !== 'brush' || !layer.visible || !layer.brushStrokes?.length) return false;
  for (const s of layer.brushStrokes) {
    if (s.isEraser) continue;
    const pad = Math.max(18, s.size / 2 + 8);
    for (const p of s.points) {
      if (Math.hypot(p.x - lx, p.y - ly) <= pad) return true;
    }
  }
  return false;
}

/** Extract external dragged image URL/name from browser HTML or URI drag payload */
function extractExternalImageFromDataTransfer(
  dt: DataTransfer
): { src: string; name: string } | null {
  const html = dt.getData('text/html');
  if (html) {
    const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (match && match[1]) {
      const src = match[1].replace(/&amp;/g, '&');
      const altMatch = html.match(/alt=["']([^"']+)["']/i);
      const fallback = src.split('/').pop()?.split('?')[0] || 'browser-image.png';
      return { src, name: (altMatch?.[1] || fallback).slice(0, 60) };
    }
  }
  const uriList = dt.getData('text/uri-list') || dt.getData('text/plain');
  if (uriList) {
    const firstUrl = uriList
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && /^(https?:|data:image\/)/i.test(l));
    if (firstUrl) {
      const fallback = firstUrl.startsWith('data:')
        ? 'pasted-image.png'
        : firstUrl.split('/').pop()?.split('?')[0] || 'web-image.png';
      return { src: firstUrl, name: fallback.slice(0, 60) };
    }
  }
  return null;
}

export const CanvasEditor: React.FC<CanvasEditorProps> = ({
  sheet,
  openDocs,
  activeDocId,
  hasPsdContent,
  tool,
  brushSettings,
  zoomMode,
  zoomPercent,
  selectedLayerIds,
  selectedClipTarget,
  cropEditLayerId,
  showGuides,
  showRulers,
  onSwitchDoc,
  onCloseDoc,
  onSelectLayer,
  onEnterCropEdit,
  onUpdateLayer,
  onMoveLayersBatch,
  onCommitHistory,
  onAddBrushStroke,
  onAddMaskBrushStroke,
  onOpenBrushPopup,
  onAddGuide,
  onUpdateGuide,
  onRemoveGuide,
  onOpenContextMenu,
  onDropPhotoOnSlot,
  onDropPhotoOnBrushLayer,
  onDropPhotoNewLayer,
  onDropExternalImage,
  onDropAssetOnCanvas,
  onDropExternalPsd,
  onOpenPsdFolder,
  onOpenPhotosFolder,
  onZoomStep,
  onZoomAt,
  photosById,
  assetsById,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const liveBrushCanvasRef = useRef<HTMLCanvasElement>(null);
  const activeStrokeRef = useRef<BrushStrokePath | null>(null);
  const [fitScale, setFitScale] = useState(0.5);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [dragHoverSlotId, setDragHoverSlotId] = useState<string | null>(null);
  const [isDragOverSheet, setIsDragOverSheet] = useState(false);
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [draggingGuide, setDraggingGuide] = useState<{
    id: string | 'new';
    orientation: 'v' | 'h';
    position: number;
  } | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ v: number | null; h: number | null }>({
    v: null,
    h: null,
  });
  const [brushTipTick, setBrushTipTick] = useState(0);

  useEffect(() => onBrushTipLoaded(() => setBrushTipTick((t) => t + 1)), []);

  const interactionRef = useRef<InteractionState | null>(null);
  const panRef = useRef<{ startX: number; startY: number; scrollL: number; scrollT: number } | null>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const rafMoveRef = useRef<number | null>(null);
  const { workWidth, workHeight, widthInches, heightInches } = sheet.spec;
  const isPaintTool = tool === 'brush' || tool === 'eraser';

  const primarySelectedId = selectedLayerIds[selectedLayerIds.length - 1] || null;

  // Spacebar hand-pan listeners
  useEffect(() => {
    const isEditable = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return Boolean(
        el &&
          (el.tagName === 'INPUT' ||
            el.tagName === 'TEXTAREA' ||
            el.tagName === 'SELECT' ||
            el.isContentEditable)
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isEditable(e.target)) {
        e.preventDefault();
        if (!e.repeat) setIsSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false);
        setIsPanning(false);
        panRef.current = null;
      }
    };
    const onBlur = () => {
      setIsSpaceHeld(false);
      setIsPanning(false);
      panRef.current = null;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const compute = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(200, rect.width - 76);
      const availH = Math.max(120, rect.height - 84);
      const s = Math.min(availW / workWidth, availH / workHeight);
      setFitScale(Math.max(0.15, Math.min(s, 1.4)));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    return () => ro.disconnect();
  }, [workWidth, workHeight]);

  const effectiveScale = zoomMode === 'fit' ? fitScale : zoomPercent / 100;

  // Keep latest values in refs so window pointer/wheel listeners attach ONCE (silky 60fps!)
  const refs = useRef({
    sheet,
    effectiveScale,
    showGuides,
    selectedLayerIds,
    selectedClipTarget,
    draggingGuide,
    workWidth,
    workHeight,
    tool,
    isSpaceHeld,
    onUpdateLayer,
    onMoveLayersBatch,
    onCommitHistory,
    onAddBrushStroke,
    onAddMaskBrushStroke,
    onAddGuide,
    onUpdateGuide,
    onRemoveGuide,
    onZoomAt,
  });
  refs.current = {
    sheet,
    effectiveScale,
    showGuides,
    selectedLayerIds,
    selectedClipTarget,
    draggingGuide,
    workWidth,
    workHeight,
    tool,
    isSpaceHeld,
    onUpdateLayer,
    onMoveLayersBatch,
    onCommitHistory,
    onAddBrushStroke,
    onAddMaskBrushStroke,
    onAddGuide,
    onUpdateGuide,
    onRemoveGuide,
    onZoomAt,
  };

  // Native non-passive Alt+Scroll cursor-anchored zoom!
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const handleWheel = (e: WheelEvent) => {
      if (!e.altKey) return;
      e.preventDefault();
      e.stopPropagation();

      const sheetEl = sheetRef.current;
      if (!sheetEl) return;

      const oldScale = refs.current.effectiveScale;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      const nextPercent = Math.max(15, Math.min(400, Math.round(oldScale * factor * 100)));
      const nextScale = nextPercent / 100;
      if (Math.abs(nextScale - oldScale) < 0.001) return;

      const vpRect = vp.getBoundingClientRect();
      const sheetRect = sheetEl.getBoundingClientRect();
      const logicalX = (e.clientX - sheetRect.left) / oldScale;
      const logicalY = (e.clientY - sheetRect.top) / oldScale;
      const cursorClientX = e.clientX;
      const cursorClientY = e.clientY;

      refs.current.onZoomAt(nextPercent);

      requestAnimationFrame(() => {
        const nextSheetEl = sheetRef.current;
        if (!nextSheetEl) return;
        const nextRect = nextSheetEl.getBoundingClientRect();
        const targetScreenX = nextRect.left + logicalX * nextScale;
        const targetScreenY = nextRect.top + logicalY * nextScale;
        const deltaX = targetScreenX - cursorClientX;
        const deltaY = targetScreenY - cursorClientY;
        if (Math.abs(deltaX) > 0.5 && vpRect.width > 0) vp.scrollLeft += deltaX;
        if (Math.abs(deltaY) > 0.5 && vpRect.height > 0) vp.scrollTop += deltaY;
      });
    };

    vp.addEventListener('wheel', handleWheel, { passive: false });
    return () => vp.removeEventListener('wheel', handleWheel);
  }, []);

  const toLogical = (clientX: number, clientY: number) => {
    const rect = sheetRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const s = refs.current.effectiveScale;
    return {
      x: (clientX - rect.left) / s,
      y: (clientY - rect.top) / s,
    };
  };

  // Hit test all overlapping layers at logical (lx, ly) top-to-bottom.
  // Supports rotated layers and always includes the base Shape/BOX layer beneath any clipping mask.
  const getLayersAtPoint = (lx: number, ly: number): AlbumLayer[] => {
    const hitSet = new Set<string>();
    const pointInLayer = (l: AlbumLayer): boolean => {
      if (l.type === 'background') return true;
      if (l.type === 'brush') return hitTestBrushLayer(l, lx, ly);
      let tx = lx;
      let ty = ly;
      if (l.rotation) {
        const cx = l.x + l.width / 2;
        const cy = l.y + l.height / 2;
        const rad = (-l.rotation * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const dx = lx - cx;
        const dy = ly - cy;
        tx = cx + dx * cos - dy * sin;
        ty = cy + dx * sin + dy * cos;
      }
      return tx >= l.x && tx <= l.x + l.width && ty >= l.y && ty <= l.y + l.height;
    };

    for (let i = sheet.layers.length - 1; i >= 0; i--) {
      const l = sheet.layers[i];
      if (!l.visible) continue;
      if (pointInLayer(l)) {
        hitSet.add(l.id);
        // If this is a clipping-mask layer (e.g. a clipped photo over a PSD Box/Shape),
        // walk downward to its base layer so the user can always right-click and select it!
        if (l.isClippingMask) {
          for (let j = i - 1; j >= 0; j--) {
            const base = sheet.layers[j];
            if (base.type === 'background') break;
            hitSet.add(base.id);
            if (!base.isClippingMask) break;
          }
        }
      }
    }

    const hits: AlbumLayer[] = [];
    for (let i = sheet.layers.length - 1; i >= 0; i--) {
      const l = sheet.layers[i];
      if (hitSet.has(l.id)) hits.push(l);
    }
    return hits;
  };

  // ONE-TIME global pointermove/pointerup listeners with rAF throttling (silky 60fps!)
  useEffect(() => {
    let latestMoveEvent: PointerEvent | null = null;

    const processPointerMove = () => {
      rafMoveRef.current = null;
      const e = latestMoveEvent;
      if (!e) return;
      const cur = refs.current;

      // Spacebar hand-pan viewport scrolling (also handled immediately in handlePointerMove)
      if (panRef.current && viewportRef.current) {
        const vp = viewportRef.current;
        vp.scrollLeft = panRef.current.scrollL - (e.clientX - panRef.current.startX);
        vp.scrollTop = panRef.current.scrollT - (e.clientY - panRef.current.startY);
        return;
      }

      if (cur.draggingGuide) {
        const pt = toLogical(e.clientX, e.clientY);
        const pos = cur.draggingGuide.orientation === 'v' ? Math.round(pt.x) : Math.round(pt.y);
        setDraggingGuide({ ...cur.draggingGuide, position: pos });
        if (cur.draggingGuide.id !== 'new') {
          cur.onUpdateGuide(cur.draggingGuide.id, pos);
        }
        return;
      }

      if (activeStrokeRef.current) {
        const pt = toLogical(e.clientX, e.clientY);
        const s = activeStrokeRef.current;
        const prevPt = s.points[s.points.length - 1];
        s.points.push({ x: pt.x, y: pt.y });
        // Imperative ZERO-re-render stroke preview onto dedicated live overlay canvas!
        const liveCanvas = liveBrushCanvasRef.current;
        if (liveCanvas) {
          const ctx = liveCanvas.getContext('2d');
          if (ctx) {
            const previewStroke: BrushStrokePath = {
              ...s,
              isEraser: false,
              color: s.isEraser ? '#ff5f6d' : s.color,
              opacity: s.isEraser ? Math.min(0.45, s.opacity) : s.opacity,
              points: prevPt ? [prevPt, { x: pt.x, y: pt.y }] : [{ x: pt.x, y: pt.y }],
            };
            renderBrushStrokesToContext(ctx, [previewStroke], 1, 1);
          }
        }
        return;
      }

      const st = interactionRef.current;
      if (!st) return;

      const scale = cur.effectiveScale;
      const dx = (e.clientX - st.startClientX) / scale;
      const dy = (e.clientY - st.startClientY) / scale;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) st.changed = true;

      if (st.mode === 'move') {
        let nx = st.origLayer.x + dx;
        let ny = st.origLayer.y + dy;
        let vGuide: number | null = null;
        let hGuide: number | null = null;
        const snapThresh = 8 / scale;

        const vTargets = [0, cur.workWidth / 2, cur.workWidth];
        const hTargets = [0, cur.workHeight / 2, cur.workHeight];
        if (cur.showGuides) {
          cur.sheet.guides.forEach((g: GuideLine) => {
            if (g.orientation === 'v') vTargets.push(g.position);
            else hTargets.push(g.position);
          });
        }

        const cx = nx + st.origLayer.width / 2;
        for (const t of vTargets) {
          if (Math.abs(cx - t) < snapThresh) {
            nx = t - st.origLayer.width / 2;
            vGuide = t;
            break;
          }
          if (Math.abs(nx - t) < snapThresh) {
            nx = t;
            vGuide = t;
            break;
          }
          if (Math.abs(nx + st.origLayer.width - t) < snapThresh) {
            nx = t - st.origLayer.width;
            vGuide = t;
            break;
          }
        }

        const cy = ny + st.origLayer.height / 2;
        for (const t of hTargets) {
          if (Math.abs(cy - t) < snapThresh) {
            ny = t - st.origLayer.height / 2;
            hGuide = t;
            break;
          }
          if (Math.abs(ny - t) < snapThresh) {
            ny = t;
            hGuide = t;
            break;
          }
          if (Math.abs(ny + st.origLayer.height - t) < snapThresh) {
            ny = t - st.origLayer.height;
            hGuide = t;
            break;
          }
        }

        const appliedDx = Math.round(nx) - st.origLayer.x;
        const appliedDy = Math.round(ny) - st.origLayer.y;
        setSnapGuides({ v: vGuide, h: hGuide });

        if (st.origLayersMap && st.origLayersMap.size > 1) {
          const moves: Array<{ id: string; x: number; y: number }> = [];
          st.origLayersMap.forEach((origPos, id) => {
            moves.push({ id, x: Math.round(origPos.x + appliedDx), y: Math.round(origPos.y + appliedDy) });
          });
          cur.onMoveLayersBatch(moves, false);
        } else {
          const origCp = st.origLayer.clippedPhoto;
          const movePatch: Partial<AlbumLayer> = { x: Math.round(nx), y: Math.round(ny) };
          if (origCp?.lockedRect) {
            movePatch.clippedPhoto = {
              ...origCp,
              lockedRect: {
                ...origCp.lockedRect,
                x: origCp.lockedRect.x + appliedDx,
                y: origCp.lockedRect.y + appliedDy,
              },
            };
          }
          cur.onUpdateLayer(st.layerId, movePatch, false);
        }
      } else if (st.mode === 'resize' && st.handle) {
        let { x, y, width, height } = st.origLayer;
        const minSize = 32;
        if (st.handle.includes('e')) width = Math.max(minSize, st.origLayer.width + dx);
        if (st.handle.includes('s')) height = Math.max(minSize, st.origLayer.height + dy);
        if (st.handle.includes('w')) {
          const nw = Math.max(minSize, st.origLayer.width - dx);
          x = st.origLayer.x + (st.origLayer.width - nw);
          width = nw;
        }
        if (st.handle.includes('n')) {
          const nh = Math.max(minSize, st.origLayer.height - dy);
          y = st.origLayer.y + (st.origLayer.height - nh);
          height = nh;
        }
        const resizePatch: Partial<AlbumLayer> = {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        };
        // PHOTOSHOP UNLINKED CLIPPING MASK: resizing a placeholder box MUST NOT resize the clipped photo!
        if (st.origLayer.type === 'clip_box' && st.origLayer.clippedPhoto) {
          const origCp = st.origLayer.clippedPhoto;
          const frozenRect =
            origCp.lockedRect ||
            (() => {
              const f = computeFittedImageRect(
                origCp.naturalWidth,
                origCp.naturalHeight,
                st.origLayer.width,
                st.origLayer.height,
                origCp.fitMode,
                origCp.scale,
                origCp.panX,
                origCp.panY
              );
              return {
                x: st.origLayer.x + f.offsetX,
                y: st.origLayer.y + f.offsetY,
                width: f.drawW,
                height: f.drawH,
              };
            })();
          resizePatch.clippedPhoto = {
            ...origCp,
            lockedRect: frozenRect,
          };
        }
        cur.onUpdateLayer(st.layerId, resizePatch, false);
      } else if (
        st.mode === 'rotate' &&
        st.centerScreenX !== undefined &&
        st.centerScreenY !== undefined
      ) {
        const angle = Math.atan2(e.clientY - st.centerScreenY, e.clientX - st.centerScreenX);
        const deltaDeg = ((angle - (st.startAngle ?? 0)) * 180) / Math.PI;
        let nextRot = Math.round(st.origLayer.rotation + deltaDeg);
        if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
        cur.onUpdateLayer(st.layerId, { rotation: nextRot }, false);
      } else if (st.mode === 'pan_inner' && st.origLayer.clippedPhoto) {
        const panDx = dx / Math.max(1, st.origLayer.width);
        const panDy = dy / Math.max(1, st.origLayer.height);
        cur.onUpdateLayer(
          st.layerId,
          {
            clippedPhoto: {
              ...st.origLayer.clippedPhoto,
              panX: Math.max(-1.2, Math.min(1.2, st.origLayer.clippedPhoto.panX + panDx)),
              panY: Math.max(-1.2, Math.min(1.2, st.origLayer.clippedPhoto.panY + panDy)),
            },
          },
          false
        );
      } else if (st.mode === 'pan_inner' && st.origLayer.type === 'image') {
        const baseCrop = st.origLayer.imageCrop || {
          scale: 1,
          panX: 0,
          panY: 0,
          fitMode: 'cover' as const,
        };
        const panDx = dx / Math.max(1, st.origLayer.width);
        const panDy = dy / Math.max(1, st.origLayer.height);
        cur.onUpdateLayer(
          st.layerId,
          {
            imageCrop: {
              ...baseCrop,
              panX: Math.max(-1.2, Math.min(1.2, baseCrop.panX + panDx)),
              panY: Math.max(-1.2, Math.min(1.2, baseCrop.panY + panDy)),
            },
          },
          false
        );
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      // Immediate zero-latency Photoshop Spacebar hand-pan (bypasses rAF queue!)
      if (panRef.current && viewportRef.current) {
        const vp = viewportRef.current;
        vp.scrollLeft = panRef.current.scrollL - (e.clientX - panRef.current.startX);
        vp.scrollTop = panRef.current.scrollT - (e.clientY - panRef.current.startY);
        return;
      }
      // Update Photoshop circular brush/eraser cursor directly on DOM (ZERO React re-renders!)
      const activePaint =
        (refs.current.tool === 'brush' || refs.current.tool === 'eraser') && !refs.current.isSpaceHeld;
      if (brushCursorRef.current && activePaint) {
        const vp = viewportRef.current;
        const inside = vp ? vp.contains(e.target as Node) : false;
        brushCursorRef.current.style.opacity = inside ? '1' : '0';
        brushCursorRef.current.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0) translate(-50%, -50%)`;
      } else if (brushCursorRef.current) {
        brushCursorRef.current.style.opacity = '0';
      }
      latestMoveEvent = e;
      if (rafMoveRef.current === null) {
        rafMoveRef.current = requestAnimationFrame(processPointerMove);
      }
    };

    const handlePointerUp = () => {
      if (rafMoveRef.current !== null) {
        cancelAnimationFrame(rafMoveRef.current);
        rafMoveRef.current = null;
      }
      if (panRef.current) {
        panRef.current = null;
        setIsPanning(false);
        return;
      }
      const cur = refs.current;

      if (cur.draggingGuide) {
        const max = cur.draggingGuide.orientation === 'v' ? cur.workWidth : cur.workHeight;
        if (cur.draggingGuide.position < 0 || cur.draggingGuide.position > max) {
          if (cur.draggingGuide.id !== 'new') cur.onRemoveGuide(cur.draggingGuide.id);
        } else if (cur.draggingGuide.id === 'new') {
          cur.onAddGuide(cur.draggingGuide.orientation, cur.draggingGuide.position);
        }
        setDraggingGuide(null);
        return;
      }

      if (activeStrokeRef.current) {
        const finished = activeStrokeRef.current;
        activeStrokeRef.current = null;
        const liveCanvas = liveBrushCanvasRef.current;
        if (liveCanvas) {
          const ctx = liveCanvas.getContext('2d');
          if (ctx) ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        }
        const primaryId = cur.selectedLayerIds[cur.selectedLayerIds.length - 1];
        const primary = cur.sheet.layers.find((l) => l.id === primaryId);
        // 1. Clipped photo with its own Alt+Mask / Layer Mask (leaves box underneath untouched!)
        if (
          primary &&
          cur.selectedClipTarget === 'photo' &&
          primary.type === 'clip_box' &&
          primary.clippedPhoto &&
          primary.photoMask?.enabled
        ) {
          const localStroke: BrushStrokePath = {
            ...finished,
            color: finished.isEraser ? '#000000' : finished.color,
            isEraser: false,
            points: finished.points.map((p) => ({
              x: p.x - primary.x,
              y: p.y - primary.y,
            })),
          };
          cur.onAddMaskBrushStroke(primary.id, localStroke, 'photo');
        } else if (primary && primary.hasLayerMask && primary.type !== 'background') {
          // 2. Layer Mask on the selected layer
          const localStroke: BrushStrokePath = {
            ...finished,
            color: finished.isEraser ? '#000000' : finished.color,
            isEraser: false,
            points: finished.points.map((p) => ({
              x: p.x - primary.x,
              y: p.y - primary.y,
            })),
          };
          cur.onAddMaskBrushStroke(primary.id, localStroke, 'slot');
        } else {
          // 3. Direct paint/erase on normal layer OR auto-create new brush layer above selected
          cur.onAddBrushStroke(finished);
        }
        return;
      }

      const st = interactionRef.current;
      if (st?.changed) cur.onCommitHistory();
      interactionRef.current = null;
      setSnapGuides({ v: null, h: null });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      if (rafMoveRef.current !== null) cancelAnimationFrame(rafMoveRef.current);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  const beginViewportPan = (e: React.PointerEvent) => {
    if (!isSpaceHeld || e.button !== 0 || !viewportRef.current) return false;
    e.preventDefault();
    e.stopPropagation();
    try {
      viewportRef.current.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    panRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollL: viewportRef.current.scrollLeft,
      scrollT: viewportRef.current.scrollTop,
    };
    setIsPanning(true);
    return true;
  };

  const beginLayerDrag = (e: React.PointerEvent, layer: AlbumLayer) => {
    if (beginViewportPan(e)) return;
    if (e.button !== 0) return;
    if (isPaintTool) return;
    if (tool === 'zoom') {
      e.stopPropagation();
      onZoomStep(e.altKey ? -20 : 20);
      return;
    }

    e.stopPropagation();
    if (editingTextId && editingTextId !== layer.id) setEditingTextId(null);

    const isAdditive = e.shiftKey || e.ctrlKey || e.metaKey;
    const alreadySelected = selectedLayerIds.includes(layer.id);
    if (isAdditive) {
      onSelectLayer(layer.id, 'toggle');
    } else if (!alreadySelected) {
      onSelectLayer(layer.id, 'single');
    }

    if (
      cropEditLayerId === layer.id &&
      ((layer.type === 'clip_box' && layer.clippedPhoto) ||
        (layer.type === 'image' && layer.imageSrc))
    ) {
      interactionRef.current = {
        mode: 'pan_inner',
        layerId: layer.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origLayer: shallowCloneLayer(layer),
      };
      return;
    }

    if (cropEditLayerId && cropEditLayerId !== layer.id) onEnterCropEdit(null);
    if (layer.locked || layer.type === 'background') return;

    const moveIds = alreadySelected && !isAdditive ? selectedLayerIds : [layer.id];
    const origLayersMap = new Map<string, { x: number; y: number }>();
    for (const id of moveIds) {
      const target = sheet.layers.find((l) => l.id === id);
      if (target && !target.locked && target.type !== 'background') {
        origLayersMap.set(target.id, { x: target.x, y: target.y });
      }
    }

    interactionRef.current = {
      mode: 'move',
      layerId: layer.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origLayer: shallowCloneLayer(layer),
      origLayersMap,
    };
  };

  const handleSheetPointerDown = (e: React.PointerEvent) => {
    if (beginViewportPan(e)) return;
    if (isPaintTool && e.button === 0) {
      e.stopPropagation();
      const pt = toLogical(e.clientX, e.clientY);
      const stroke: BrushStrokePath = {
        id: `str-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        points: [{ x: pt.x, y: pt.y }],
        size: brushSettings.size,
        opacity: brushSettings.opacity / 100,
        hardness: brushSettings.hardness,
        feather: brushSettings.feather,
        flow: brushSettings.flow / 100,
        spacing: brushSettings.spacing,
        color: brushSettings.color,
        isEraser: tool === 'eraser',
        presetId: brushSettings.presetId,
        customBrushSrc: brushSettings.customBrushSrc,
        useCustomBrushColor: brushSettings.useCustomBrushColor,
      };
      activeStrokeRef.current = stroke;
      const liveCanvas = liveBrushCanvasRef.current;
      if (liveCanvas) {
        if (liveCanvas.width !== workWidth) liveCanvas.width = workWidth;
        if (liveCanvas.height !== workHeight) liveCanvas.height = workHeight;
        const ctx = liveCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, workWidth, workHeight);
          renderBrushStrokesToContext(
            ctx,
            [
              {
                ...stroke,
                isEraser: false,
                color: stroke.isEraser ? '#ff5f6d' : stroke.color,
                opacity: stroke.isEraser ? Math.min(0.45, stroke.opacity) : stroke.opacity,
              },
            ],
            1,
            1
          );
        }
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent, fallbackLayerId?: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (isPaintTool) {
      onOpenBrushPopup(e.clientX, e.clientY);
      return;
    }
    const pt = toLogical(e.clientX, e.clientY);
    const stacked = getLayersAtPoint(pt.x, pt.y);
    const chosenId = fallbackLayerId || stacked[0]?.id || sheet.layers[0]?.id;
    if (!chosenId) return;
    if (!selectedLayerIds.includes(chosenId)) {
      onSelectLayer(chosenId, 'single');
    }
    onOpenContextMenu(
      e.clientX,
      e.clientY,
      chosenId,
      stacked.map((l) => l.id)
    );
  };

  const beginResize = (e: React.PointerEvent, layer: AlbumLayer, handle: HandleDir) => {
    if (beginViewportPan(e)) return;
    e.stopPropagation();
    if (layer.locked) return;
    interactionRef.current = {
      mode: 'resize',
      layerId: layer.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origLayer: shallowCloneLayer(layer),
    };
  };

  const beginRotate = (e: React.PointerEvent, layer: AlbumLayer) => {
    if (beginViewportPan(e)) return;
    e.stopPropagation();
    if (layer.locked || !sheetRef.current) return;
    const rect = sheetRef.current.getBoundingClientRect();
    const cx = rect.left + (layer.x + layer.width / 2) * effectiveScale;
    const cy = rect.top + (layer.y + layer.height / 2) * effectiveScale;
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
    interactionRef.current = {
      mode: 'rotate',
      layerId: layer.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origLayer: shallowCloneLayer(layer),
      centerScreenX: cx,
      centerScreenY: cy,
      startAngle,
    };
  };

  const selectedLayer = sheet.layers.find((l) => l.id === primarySelectedId) || null;
  const selectedSet = new Set(selectedLayerIds);
  const cropLayer = sheet.layers.find((l) => l.id === cropEditLayerId) || null;

  const handleSheetDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOverSheet(false);
    setDragHoverSlotId(null);

    if (!sheetRef.current) return;
    const pt = toLogical(e.clientX, e.clientY);

    // 1. OS Files: PSDs or transparent PNG/JPG/WebP images
    const droppedFiles = Array.from(e.dataTransfer.files || []);
    const psdFiles = droppedFiles.filter((f) => /\.psd$/i.test(f.name));
    if (psdFiles.length > 0) {
      onDropExternalPsd(psdFiles);
      return;
    }
    const imgFiles = droppedFiles.filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length > 0) {
      for (const f of imgFiles) {
        const url = URL.createObjectURL(f);
        onDropExternalImage(url, f.name, pt.x, pt.y);
      }
      return;
    }

    // 2. Internal filmstrip photo — check if dropped onto a painted Brush Layer!
    const photoId = e.dataTransfer.getData('application/x-rapid-photo');
    if (photoId && photosById.has(photoId)) {
      const hitBrush = [...sheet.layers]
        .reverse()
        .find((l) => hitTestBrushLayer(l, pt.x, pt.y));
      if (hitBrush) {
        onDropPhotoOnBrushLayer(hitBrush.id, photoId);
        return;
      }
      onDropPhotoNewLayer(photoId, pt.x, pt.y);
      return;
    }

    // 3. Internal Studio Asset (when dropping a mask directly onto an image/box, hit-test THAT layer!)
    const assetId = e.dataTransfer.getData('application/x-rapid-asset');
    if (assetId && assetsById.has(assetId)) {
      const asset = assetsById.get(assetId)!;
      const hitNonBg = getLayersAtPoint(pt.x, pt.y).find(
        (l) => l.type === 'clip_box' || l.type === 'image'
      );
      onDropAssetOnCanvas(asset, pt.x, pt.y, hitNonBg?.id ?? primarySelectedId);
      return;
    }

    // 4. Dragged directly from ANY browser tab (<img src> or image URL)
    const ext = extractExternalImageFromDataTransfer(e.dataTransfer);
    if (ext) {
      onDropExternalImage(ext.src, ext.name, pt.x, pt.y);
    }
  };

  const viewportCursor = isSpaceHeld
    ? isPanning
      ? 'cursor-grabbing'
      : 'cursor-grab'
    : isPaintTool
    ? 'cursor-none'
    : tool === 'zoom'
    ? 'cursor-zoom-in'
    : '';

  return (
    <div className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#111113]">
      {/* Multi-PSD Open Document Tab Bar (Photoshop-style) */}
      <div className="h-7 shrink-0 flex items-center gap-0.5 bg-[#141417] border-b border-white/10 px-1.5 select-none overflow-x-auto no-scrollbar">
        {openDocs.map((doc) => {
          const isActive = doc.id === activeDocId;
          return (
            <button
              key={doc.id}
              onClick={() => onSwitchDoc(doc.id)}
              className={`group flex items-center gap-1.5 h-full px-2.5 text-[11px] rounded-t-[3px] max-w-[240px] shrink-0 border-x transition-colors ${
                isActive
                  ? 'bg-[#1f1f24] border-t-2 border-t-[#E5A93C] border-x-white/10 text-zinc-100'
                  : 'bg-[#18181c] border-t-2 border-t-transparent border-x-white/5 text-zinc-400 hover:text-zinc-200 hover:bg-[#1c1c22]'
              }`}
            >
              <FileImage
                className={`w-3 h-3 shrink-0 ${isActive ? 'text-[#E5A93C]' : 'text-zinc-500'}`}
              />
              <span className="truncate font-medium">{doc.title}</span>
              {isActive && (
                <span className="text-[9px] font-mono-tabular text-zinc-400 shrink-0">
                  {Math.round(effectiveScale * 100)}%
                </span>
              )}
              <span
                role="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseDoc(doc.id);
                }}
                title={`Close ${doc.title}`}
                className="ml-0.5 p-0.5 rounded text-zinc-500 hover:text-white hover:bg-white/15 shrink-0"
              >
                <X className="w-2.5 h-2.5" />
              </span>
            </button>
          );
        })}
        {openDocs.length === 0 && (
          <span className="text-[10px] font-mono-tabular text-zinc-500 px-2">
            No PSD open · Open a template or create new (Ctrl+N)
          </span>
        )}
      </div>

      {/* Top Ruler */}
      {showRulers && (
        <div className="h-5 shrink-0 flex bg-[#1a1a1e] border-b border-white/10 select-none">
          <div className="w-5 shrink-0 border-r border-white/10 bg-[#141417]" />
          <div
            onPointerDown={(e) => {
              const pt = toLogical(e.clientX, e.clientY);
              setDraggingGuide({ id: 'new', orientation: 'h', position: Math.round(pt.y) });
            }}
            title="Drag down to add a horizontal guide"
            className="flex-1 relative overflow-hidden cursor-row-resize"
          >
            <div
              className="absolute inset-y-0 flex items-end"
              style={{ left: '50%', transform: 'translateX(-50%)', width: workWidth * effectiveScale }}
            >
              {Array.from({ length: Math.floor(widthInches) + 1 }).map((_, idx) => {
                const pct = (idx / widthInches) * 100;
                const major = idx % 2 === 0;
                return (
                  <div
                    key={idx}
                    style={{ left: `${pct}%` }}
                    className="absolute bottom-0 flex flex-col items-center -translate-x-1/2"
                  >
                    {major && (
                      <span className="text-[8px] font-mono-tabular text-zinc-400 leading-none mb-0.5">
                        {idx}
                      </span>
                    )}
                    <div className={`w-px bg-zinc-500 ${major ? 'h-2' : 'h-1'}`} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Ruler */}
        {showRulers && (
          <div
            onPointerDown={(e) => {
              const pt = toLogical(e.clientX, e.clientY);
              setDraggingGuide({ id: 'new', orientation: 'v', position: Math.round(pt.x) });
            }}
            title="Drag right to add a vertical guide"
            className="w-5 shrink-0 bg-[#1a1a1e] border-r border-white/10 relative overflow-hidden cursor-col-resize select-none"
          >
            <div
              className="absolute inset-x-0"
              style={{ top: '50%', transform: 'translateY(-50%)', height: workHeight * effectiveScale }}
            >
              {Array.from({ length: Math.floor(heightInches) + 1 }).map((_, idx) => {
                const pct = (idx / heightInches) * 100;
                const major = idx % 2 === 0;
                return (
                  <div
                    key={idx}
                    style={{ top: `${pct}%` }}
                    className="absolute right-0 flex items-center -translate-y-1/2"
                  >
                    {major && (
                      <span className="text-[7px] font-mono-tabular text-zinc-400 leading-none mr-0.5">
                        {idx}
                      </span>
                    )}
                    <div className={`h-px bg-zinc-500 ${major ? 'w-2' : 'w-1'}`} />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Center Canvas Viewport — Photoshop overscroll stage (all 4 corners reachable!) */}
        <div
          ref={viewportRef}
          className={`relative flex-1 min-w-0 min-h-0 overflow-auto overscroll-none canvas-workspace-bg flex select-none ${viewportCursor}`}
          style={{ scrollBehavior: 'auto' }}
          onPointerEnter={(e) => {
            if (brushCursorRef.current && isPaintTool && !isSpaceHeld) {
              brushCursorRef.current.style.opacity = '1';
              brushCursorRef.current.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0) translate(-50%, -50%)`;
            }
          }}
          onPointerLeave={() => {
            if (brushCursorRef.current) brushCursorRef.current.style.opacity = '0';
          }}
          onPointerDown={(e) => {
            if (beginViewportPan(e)) return;
            if (isPaintTool) return;
            onSelectLayer(null, 'single');
            setEditingTextId(null);
            if (cropEditLayerId) onEnterCropEdit(null);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOverSheet(true);
          }}
          onDragLeave={() => setIsDragOverSheet(false)}
          onDrop={handleSheetDrop}
        >
          <div
            className="relative shrink-0 m-auto"
            style={{
              padding: zoomPercent >= 90 || effectiveScale > 0.72 ? '42vh 42vw' : '48px',
            }}
          >
            <div
              className="relative shrink-0"
              style={{
                width: workWidth * effectiveScale,
                height: workHeight * effectiveScale,
              }}
            >
            {showGuides && (
              <div className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-mono-tabular text-sky-400/90 whitespace-nowrap">
                50% Center Fold · {widthInches / 2} in
              </div>
            )}

            <div className="pointer-events-none absolute -bottom-5 left-0 text-[10px] font-mono-tabular text-zinc-500 whitespace-nowrap">
              {widthInches}×{heightInches} in · {sheet.spec.dpi} DPI ({Math.round(widthInches * sheet.spec.dpi)}×{Math.round(heightInches * sheet.spec.dpi)} px)
            </div>
            <div className="pointer-events-none absolute -bottom-5 right-0 text-[10px] font-mono-tabular text-zinc-500 whitespace-nowrap">
              {Math.round(effectiveScale * 100)}% · Alt+Scroll zoom · Space pan
            </div>

            {/* Logical Sheet */}
            <div
              ref={sheetRef}
              onPointerDown={handleSheetPointerDown}
              onContextMenu={(e) => handleContextMenu(e)}
              className={`relative origin-top-left shadow-[0_24px_70px_rgba(0,0,0,0.7)] overflow-hidden ${
                isDragOverSheet ? 'ring-2 ring-[#E5A93C]' : 'ring-1 ring-white/15'
              }`}
              style={{
                width: workWidth,
                height: workHeight,
                transform: `scale(${effectiveScale})`,
                backgroundColor: '#18181b',
              }}
            >
              {sheet.layers.map((layer, index) => {
                if (!layer.visible) return null;

                const isCroppingThis = cropEditLayerId === layer.id;
                const isDimmedByCrop = Boolean(cropEditLayerId && cropEditLayerId !== layer.id);
                const maskStyle = maskCssStyle(
                  layer.maskShape,
                  layer.cornerRadius,
                  layer.maskUrl
                );

                const prevLayer =
                  layer.isClippingMask && index > 0 ? sheet.layers[index - 1] : null;

                const shadowRgba = hexToRgba(layer.shadow.color, layer.shadow.opacity / 100);
                const maskStrokeFilter = buildMaskStrokeFilter(layer);
                const shadowFilter =
                  layer.shadow.enabled && (layer.maskUrl || layer.type === 'text')
                    ? `drop-shadow(${layer.shadow.offsetX}px ${layer.shadow.offsetY}px ${Math.max(1, layer.shadow.blur / 2)}px ${shadowRgba})`
                    : undefined;
                const hueSatFilter = hueSatToCssFilter(layer.hueSat);
                const combinedFilter =
                  [hueSatFilter, maskStrokeFilter, shadowFilter].filter(Boolean).join(' ') || undefined;

                const commonBoxStyle: React.CSSProperties = {
                  position: 'absolute',
                  left: prevLayer ? layer.x - prevLayer.x : layer.x,
                  top: prevLayer ? layer.y - prevLayer.y : layer.y,
                  width: layer.width,
                  height: layer.height,
                  opacity: isDimmedByCrop ? (layer.opacity / 100) * 0.35 : layer.opacity / 100,
                  mixBlendMode: layer.blendMode,
                  transform: `rotate(${layer.rotation}deg) scale(${layer.flipX ? -1 : 1}, ${
                    layer.flipY ? -1 : 1
                  })`,
                  transformOrigin: 'center center',
                  boxShadow:
                    layer.shadow.enabled && !layer.maskUrl && layer.type !== 'text'
                      ? `${layer.shadow.offsetX}px ${layer.shadow.offsetY}px ${layer.shadow.blur}px ${shadowRgba}`
                      : undefined,
                  filter: combinedFilter,
                  cursor: isSpaceHeld
                    ? isPanning
                      ? 'grabbing'
                      : 'grab'
                    : isPaintTool
                    ? 'none'
                    : isCroppingThis
                    ? 'grab'
                    : layer.locked || layer.type === 'background'
                    ? 'default'
                    : 'move',
                  pointerEvents: isPaintTool || isSpaceHeld ? 'none' : 'auto',
                };

                const co = layer.colorOverlay;
                const hasColorOverlay = Boolean(co?.enabled && (co.opacity ?? 0) > 0);

                const content = (() => {
                  if (layer.type === 'background') {
                    return (
                      <div
                        key={layer.id}
                        onPointerDown={(e) => beginLayerDrag(e, layer)}
                        onContextMenu={(e) => handleContextMenu(e, layer.id)}
                        className="absolute inset-0"
                        style={{
                          backgroundColor: layer.bgColor || '#ffffff',
                          backgroundImage: layer.bgImageSrc
                            ? `url(${layer.bgImageSrc})`
                            : layer.bgGradient,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                          opacity: isDimmedByCrop ? (layer.opacity / 100) * 0.45 : layer.opacity / 100,
                        }}
                      >
                        {hasColorOverlay && co && (
                          <div
                            className="absolute inset-0 pointer-events-none"
                            style={{
                              backgroundColor: co.color,
                              opacity: co.opacity / 100,
                              mixBlendMode: co.blendMode,
                            }}
                          />
                        )}
                      </div>
                    );
                  }

                  if (layer.type === 'brush') {
                    return (
                      <BrushLayerCanvas
                        key={layer.id}
                        strokes={layer.brushStrokes || []}
                        width={workWidth}
                        height={workHeight}
                        opacity={layer.opacity / 100}
                        blendMode={layer.blendMode}
                        tipTick={brushTipTick}
                      />
                    );
                  }

                  if (layer.type === 'clip_box') {
                    const isDropTarget = dragHoverSlotId === layer.id;
                    const cp = layer.clippedPhoto;
                    const fitted = cp
                      ? cp.lockedRect
                        ? {
                            offsetX: cp.lockedRect.x - layer.x,
                            offsetY: cp.lockedRect.y - layer.y,
                            drawW: cp.lockedRect.width,
                            drawH: cp.lockedRect.height,
                          }
                        : computeFittedImageRect(
                            cp.naturalWidth,
                            cp.naturalHeight,
                            layer.width,
                            layer.height,
                            cp.fitMode,
                            cp.scale,
                            cp.panX,
                            cp.panY
                          )
                      : null;

                    return (
                      <MaskedLayerShell key={layer.id} layer={layer}>
                        {(layerMaskCss) => (
                          <div
                            style={{ ...commonBoxStyle, ...(cp ? undefined : layerMaskCss) }}
                            onPointerDown={(e) => beginLayerDrag(e, layer)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (cp) {
                                onSelectLayer(layer.id, 'single');
                                onEnterCropEdit(layer.id);
                              }
                            }}
                            onWheel={(e) => {
                              if (!isCroppingThis || !cp || e.altKey) return;
                              e.preventDefault();
                              e.stopPropagation();
                              const delta = e.deltaY < 0 ? 0.08 : -0.08;
                              const nextScale = Math.max(0.4, Math.min(3.5, cp.scale + delta));
                              onUpdateLayer(layer.id, {
                                clippedPhoto: { ...cp, scale: Number(nextScale.toFixed(2)) },
                              });
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragHoverSlotId(layer.id);
                            }}
                            onDragLeave={() => {
                              if (dragHoverSlotId === layer.id) setDragHoverSlotId(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setDragHoverSlotId(null);
                              setIsDragOverSheet(false);
                              const droppedFiles = Array.from(e.dataTransfer.files || []);
                              const psdFiles = droppedFiles.filter((f) => /\.psd$/i.test(f.name));
                              if (psdFiles.length > 0) {
                                onDropExternalPsd(psdFiles);
                                return;
                              }
                              const photoId = e.dataTransfer.getData('application/x-rapid-photo');
                              if (photoId) {
                                onDropPhotoOnSlot(layer.id, photoId);
                                return;
                              }
                              const assetId = e.dataTransfer.getData('application/x-rapid-asset');
                              if (assetId && assetsById.has(assetId)) {
                                onDropAssetOnCanvas(assetsById.get(assetId)!, layer.x, layer.y, layer.id);
                                return;
                              }
                              const ext = extractExternalImageFromDataTransfer(e.dataTransfer);
                              if (ext) {
                                onDropExternalImage(ext.src, ext.name, layer.x + layer.width / 2, layer.y + layer.height / 2);
                              }
                            }}
                            onContextMenu={(e) => handleContextMenu(e, layer.id)}
                          >
                            <div
                              className={`relative w-full h-full overflow-hidden ${
                                !cp && !layer.originalShapeSrc && !layer.stroke.enabled
                                  ? 'border border-dashed border-white/30'
                                  : ''
                              }`}
                              style={{
                                backgroundColor:
                                  cp || layer.originalShapeSrc || layer.maskUrl
                                    ? 'transparent'
                                    : layer.shapeFillColor || layer.boxFillColor || '#232329',
                                ...maskStyle,
                              }}
                            >
                                {cp && fitted ? (
                                <>
                                  {layer.originalShapeSrc && !layer.shapeModified ? (
                                    <img
                                      src={layer.originalShapeSrc}
                                      alt=""
                                      draggable={false}
                                      className="pointer-events-none absolute inset-0 w-full h-full object-fill"
                                      style={layerMaskCss}
                                    />
                                  ) : !layer.maskUrl && (layer.shapeFillColor || layer.boxFillColor) ? (
                                    <div
                                      className="pointer-events-none absolute inset-0"
                                      style={{
                                        backgroundColor: layer.shapeFillColor || layer.boxFillColor,
                                        ...layerMaskCss,
                                      }}
                                    />
                                  ) : null}
                                  <PhotoMaskedImg
                                    layer={layer}
                                    cp={cp}
                                    fitted={fitted}
                                    tipTick={brushTipTick}
                                  />
                                </>
                              ) : layer.originalShapeSrc && !layer.shapeModified ? (
                                <img
                                  src={layer.originalShapeSrc}
                                  alt={layer.name}
                                  draggable={false}
                                  decoding="async"
                                  className="pointer-events-none w-full h-full object-fill"
                                />
                              ) : layer.maskUrl ? (
                                <div
                                  className="w-full h-full"
                                  style={{
                                    backgroundColor: layer.shapeFillColor || layer.boxFillColor || 'rgba(59,59,71,0.95)',
                                    ...maskStyle,
                                  }}
                                />
                              ) : (
                                <div
                                  className="w-full h-full flex flex-col items-center justify-center text-zinc-400"
                                  style={{
                                    backgroundColor:
                                      layer.shapeFillColor ||
                                      layer.boxFillColor ||
                                      'rgba(29,29,34,0.85)',
                                  }}
                                >
                                  <span
                                    className={`text-sm font-mono-tabular font-semibold tracking-wider ${
                                      layer.slotOrientation === 'portrait'
                                        ? 'text-yellow-400'
                                        : 'text-zinc-300'
                                    }`}
                                  >
                                    {layer.name}
                                  </span>
                                  <span className="mt-1 text-xs text-zinc-500">
                                    {layer.slotOrientation === 'portrait' ? 'Portrait' : 'Landscape'} · Drop or dbl-click photo
                                  </span>
                                </div>
                              )}

                              {hasColorOverlay && co && (
                                <div
                                  className="absolute inset-0 pointer-events-none"
                                  style={{
                                    backgroundColor: co.color,
                                    opacity: co.opacity / 100,
                                    mixBlendMode: co.blendMode,
                                  }}
                                />
                              )}

                              {isDropTarget && (
                                <div className="absolute inset-0 bg-[#E5A93C]/25 ring-4 ring-inset ring-[#E5A93C] flex items-center justify-center pointer-events-none">
                                  <span className="px-3 py-1 bg-[#0D0D0F]/90 text-[#E5A93C] text-sm font-semibold rounded">
                                    Drop to Clip
                                  </span>
                                </div>
                              )}

                              {isCroppingThis && (
                                <div className="absolute inset-0 ring-4 ring-inset ring-sky-400 pointer-events-none" />
                              )}
                            </div>

                            {/* Zero-shift Border / Stroke overlay matching mask shape & position */}
                            {renderZeroShiftStrokeOverlay(layer)}
                          </div>
                        )}
                      </MaskedLayerShell>
                    );
                  }

                  if (layer.type === 'text') {
                    const isEditing = editingTextId === layer.id;
                    const textStrokeStyle: React.CSSProperties = layer.stroke.enabled
                      ? { WebkitTextStroke: `${Math.max(1, layer.stroke.width * 0.5)}px ${layer.stroke.color}` }
                      : {};
                    const effectiveTextColor =
                      hasColorOverlay && co && co.blendMode === 'normal' && co.opacity >= 85
                        ? co.color
                        : layer.textColor || '#18181b';
                    return (
                      <MaskedLayerShell key={layer.id} layer={layer}>
                        {(layerMaskCss) => (
                          <div
                            style={{ ...commonBoxStyle, ...layerMaskCss }}
                            onPointerDown={(e) => beginLayerDrag(e, layer)}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              if (!layer.locked) setEditingTextId(layer.id);
                            }}
                            onContextMenu={(e) => handleContextMenu(e, layer.id)}
                            className="flex items-center justify-center"
                          >
                            {isEditing ? (
                              <textarea
                                autoFocus
                                value={layer.textContent || ''}
                                onChange={(e) =>
                                  onUpdateLayer(layer.id, { textContent: e.target.value }, false)
                                }
                                onBlur={() => {
                                  setEditingTextId(null);
                                  onCommitHistory();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    setEditingTextId(null);
                                    onCommitHistory();
                                  }
                                  e.stopPropagation();
                                }}
                                className="w-full h-full bg-black/20 text-center outline-none resize-none border border-[#E5A93C]"
                                style={{
                                  fontFamily: `"${layer.fontFamily || 'Cormorant Garamond'}", serif`,
                                  fontSize: layer.fontSize || 44,
                                  fontWeight: layer.fontWeight || 600,
                                  fontStyle: layer.fontStyle || 'normal',
                                  color: layer.textColor || '#18181b',
                                  letterSpacing: `${layer.letterSpacing || 0}px`,
                                  textAlign: layer.textAlign || 'center',
                                  lineHeight: layer.lineHeight || 1.15,
                                }}
                              />
                            ) : (
                              <div className="relative w-full h-full flex items-center">
                                <div
                                  className="w-full h-full flex items-center whitespace-pre-wrap"
                                  style={{
                                    fontFamily: `"${layer.fontFamily || 'Cormorant Garamond'}", serif`,
                                    fontSize: layer.fontSize || 44,
                                    fontWeight: layer.fontWeight || 600,
                                    fontStyle: layer.fontStyle || 'normal',
                                    color: effectiveTextColor,
                                    letterSpacing: `${layer.letterSpacing || 0}px`,
                                    textAlign: layer.textAlign || 'center',
                                    justifyContent:
                                      layer.textAlign === 'left'
                                        ? 'flex-start'
                                        : layer.textAlign === 'right'
                                        ? 'flex-end'
                                        : 'center',
                                    lineHeight: layer.lineHeight || 1.15,
                                    ...textStrokeStyle,
                                  }}
                                >
                                  {layer.textContent}
                                </div>
                                {hasColorOverlay && co && !(co.blendMode === 'normal' && co.opacity >= 85) && (
                                  <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-0 flex items-center whitespace-pre-wrap"
                                    style={{
                                      fontFamily: `"${layer.fontFamily || 'Cormorant Garamond'}", serif`,
                                      fontSize: layer.fontSize || 44,
                                      fontWeight: layer.fontWeight || 600,
                                      fontStyle: layer.fontStyle || 'normal',
                                      color: co.color,
                                      opacity: co.opacity / 100,
                                      mixBlendMode: co.blendMode,
                                      letterSpacing: `${layer.letterSpacing || 0}px`,
                                      textAlign: layer.textAlign || 'center',
                                      justifyContent:
                                        layer.textAlign === 'left'
                                          ? 'flex-start'
                                          : layer.textAlign === 'right'
                                          ? 'flex-end'
                                          : 'center',
                                      lineHeight: layer.lineHeight || 1.15,
                                    }}
                                  >
                                    {layer.textContent}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </MaskedLayerShell>
                    );
                  }

                  const isClippedToBrush = Boolean(prevLayer && prevLayer.type === 'brush');
                  const imgCrop = layer.imageCrop;
                  const imgFitted =
                    layer.imageSrc && (isClippedToBrush || imgCrop)
                      ? computeFittedImageRect(
                          layer.naturalWidth || layer.width,
                          layer.naturalHeight || layer.height,
                          layer.width,
                          layer.height,
                          imgCrop?.fitMode || 'cover',
                          imgCrop?.scale ?? 1,
                          imgCrop?.panX ?? 0,
                          imgCrop?.panY ?? 0
                        )
                      : null;

                  return (
                    <MaskedLayerShell key={layer.id} layer={layer}>
                      {(layerMaskCss) => (
                        <div
                          style={{ ...commonBoxStyle, ...layerMaskCss }}
                          onPointerDown={(e) => beginLayerDrag(e, layer)}
                          onDoubleClick={(e) => {
                            if (layer.type === 'image' && layer.imageSrc && (isClippedToBrush || imgCrop)) {
                              e.stopPropagation();
                              onSelectLayer(layer.id, 'single');
                              onEnterCropEdit(layer.id);
                            }
                          }}
                          onWheel={(e) => {
                            if (!isCroppingThis || !layer.imageSrc || e.altKey) return;
                            e.preventDefault();
                            e.stopPropagation();
                            const curCrop = layer.imageCrop || {
                              scale: 1,
                              panX: 0,
                              panY: 0,
                              fitMode: 'cover' as const,
                            };
                            const delta = e.deltaY < 0 ? 0.08 : -0.08;
                            const nextScale = Math.max(0.4, Math.min(3.5, curCrop.scale + delta));
                            onUpdateLayer(layer.id, {
                              imageCrop: { ...curCrop, scale: Number(nextScale.toFixed(2)) },
                            });
                          }}
                          onContextMenu={(e) => handleContextMenu(e, layer.id)}
                        >
                          <div className="relative w-full h-full overflow-hidden" style={maskStyle}>
                            {layer.isShapeLayer && layer.shapeFillColor && (!layer.imageSrc || layer.shapeModified) ? (
                              <div
                                className="w-full h-full pointer-events-none"
                                style={{ backgroundColor: layer.shapeFillColor }}
                              />
                            ) : layer.imageSrc && layer.brushStrokes?.length ? (
                              <BrushableImageCanvas
                                src={layer.imageSrc}
                                strokes={layer.brushStrokes}
                                width={layer.width}
                                height={layer.height}
                                tipTick={brushTipTick}
                              />
                            ) : layer.imageSrc && imgFitted ? (
                              <img
                                src={layer.imageSrc}
                                alt={layer.name}
                                draggable={false}
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="pointer-events-none select-none max-w-none absolute"
                                style={{
                                  left: imgFitted.offsetX,
                                  top: imgFitted.offsetY,
                                  width: imgFitted.drawW,
                                  height: imgFitted.drawH,
                                }}
                              />
                            ) : layer.imageSrc ? (
                              <img
                                src={layer.imageSrc}
                                alt={layer.name}
                                draggable={false}
                                decoding="async"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain pointer-events-none"
                              />
                            ) : layer.brushStrokes?.length ? (
                              <BrushLayerCanvas
                                strokes={layer.brushStrokes}
                                width={Math.max(2, Math.round(layer.width))}
                                height={Math.max(2, Math.round(layer.height))}
                                tipTick={brushTipTick}
                              />
                            ) : null}

                            {isCroppingThis && (
                              <div className="absolute inset-0 ring-4 ring-inset ring-sky-400 pointer-events-none" />
                            )}

                            {hasColorOverlay && co && (
                              <div
                                className="absolute inset-0 pointer-events-none"
                                style={{
                                  backgroundColor: co.color,
                                  opacity: co.opacity / 100,
                                  mixBlendMode: co.blendMode,
                                  ...(layer.imageSrc
                                    ? {
                                        WebkitMaskImage: `url(${layer.imageSrc})`,
                                        maskImage: `url(${layer.imageSrc})`,
                                        WebkitMaskSize: 'contain',
                                        maskSize: 'contain',
                                        WebkitMaskPosition: 'center',
                                        maskPosition: 'center',
                                        WebkitMaskRepeat: 'no-repeat',
                                        maskRepeat: 'no-repeat',
                                      }
                                    : {}),
                                }}
                              />
                            )}
                          </div>

                          {/* Zero-shift Border / Stroke overlay matching mask shape & position */}
                          {renderZeroShiftStrokeOverlay(layer)}
                        </div>
                      )}
                    </MaskedLayerShell>
                  );
                })();

                if (prevLayer && prevLayer.type === 'brush') {
                  return (
                    <BrushSilhouetteClipWrapper
                      key={`clip-brush-${layer.id}`}
                      strokes={prevLayer.brushStrokes || []}
                      workWidth={workWidth}
                      workHeight={workHeight}
                      tipTick={brushTipTick}
                    >
                      {content}
                    </BrushSilhouetteClipWrapper>
                  );
                }

                if (prevLayer) {
                  return (
                    <div
                      key={`clip-${layer.id}`}
                      style={{
                        position: 'absolute',
                        left: prevLayer.x,
                        top: prevLayer.y,
                        width: prevLayer.width,
                        height: prevLayer.height,
                        overflow: 'hidden',
                        pointerEvents: 'none',
                      }}
                    >
                      {content}
                    </div>
                  );
                }
                return content;
              })}

              {/* Imperative Zero-Lag Live Brush / Eraser Stroke Overlay Canvas (0 React re-renders!) */}
              <canvas
                ref={liveBrushCanvasRef}
                width={workWidth}
                height={workHeight}
                className="pointer-events-none absolute inset-0 w-full h-full z-20"
              />

              {/* Clean Empty Workspace Guide */}
              {!hasPsdContent && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-zinc-700">
                  <div className="pointer-events-auto flex flex-col items-center gap-3 px-8 py-6 bg-white/85 backdrop-blur-sm rounded-lg border border-black/10 shadow-xl">
                    <p className="text-xl font-semibold text-zinc-900">
                      Ready to Design ({widthInches}×{heightInches} in @ {sheet.spec.dpi} DPI)
                    </p>
                    <p className="text-sm text-zinc-600 text-center max-w-md">
                      Load your local Photos folder and PSD Templates folder, or drag & drop any{' '}
                      <code className="font-mono-tabular font-semibold">.psd</code> or image from any browser directly onto this canvas.
                    </p>
                    <div className="flex items-center gap-3 mt-1">
                      <button
                        onClick={onOpenPhotosFolder}
                        className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#18181b] text-white rounded hover:bg-zinc-800 transition-colors"
                      >
                        <FolderOpen className="w-4 h-4 text-[#E5A93C]" />
                        Open Photos Folder
                      </button>
                      <button
                        onClick={onOpenPsdFolder}
                        className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#E5A93C] text-[#0D0D0F] rounded hover:bg-[#f0b951] transition-colors"
                      >
                        <FolderOpen className="w-4 h-4" />
                        Load PSD Templates
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Photoshop Guidelines (Ctrl+H toggles all!) */}
              {showGuides && (
                <>
                  <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[2px] bg-sky-400/75" />

                  {sheet.guides.map((g) => (
                    <div
                      key={g.id}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        if (g.locked) return;
                        setDraggingGuide({
                          id: g.id,
                          orientation: g.orientation,
                          position: g.position,
                        });
                      }}
                      title="Drag to move guide (drag off canvas to delete)"
                      className={`absolute z-20 ${
                        g.orientation === 'v'
                          ? 'top-0 bottom-0 w-2 -ml-1 cursor-col-resize'
                          : 'left-0 right-0 h-2 -mt-1 cursor-row-resize'
                      }`}
                      style={
                        g.orientation === 'v' ? { left: g.position } : { top: g.position }
                      }
                    >
                      <div
                        className={`bg-sky-400 ${
                          g.orientation === 'v' ? 'w-[1.5px] h-full mx-auto' : 'h-[1.5px] w-full my-auto'
                        }`}
                      />
                    </div>
                  ))}
                </>
              )}

              {draggingGuide && draggingGuide.id === 'new' && (
                <div
                  className={`pointer-events-none absolute z-30 bg-sky-400 ${
                    draggingGuide.orientation === 'v'
                      ? 'top-0 bottom-0 w-[2px]'
                      : 'left-0 right-0 h-[2px]'
                  }`}
                  style={
                    draggingGuide.orientation === 'v'
                      ? { left: draggingGuide.position }
                      : { top: draggingGuide.position }
                  }
                />
              )}

              {snapGuides.v !== null && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[#E5A93C]"
                  style={{ left: snapGuides.v }}
                />
              )}
              {snapGuides.h !== null && (
                <div
                  className="pointer-events-none absolute left-0 right-0 h-[2px] bg-[#E5A93C]"
                  style={{ top: snapGuides.h }}
                />
              )}
            </div>

            {/* Secondary Selected Layer Outlines (multi-layer selection) */}
            {!isPaintTool &&
              sheet.layers
                .filter(
                  (l) =>
                    selectedSet.has(l.id) &&
                    l.id !== primarySelectedId &&
                    l.visible &&
                    l.type !== 'background' &&
                    l.type !== 'brush'
                )
                .map((l) => (
                  <div
                    key={`sel-${l.id}`}
                    className="pointer-events-none absolute border border-[#E5A93C]/85 border-dashed"
                    style={{
                      left: l.x * effectiveScale,
                      top: l.y * effectiveScale,
                      width: l.width * effectiveScale,
                      height: l.height * effectiveScale,
                      transform: `rotate(${l.rotation}deg)`,
                      transformOrigin: 'center center',
                    }}
                  />
                ))}

            {/* Primary Selected Layer Bounding Box & Transform Handles */}
            {selectedLayer &&
              selectedLayer.visible &&
              selectedLayer.type !== 'background' &&
              selectedLayer.type !== 'brush' &&
              !isPaintTool &&
              cropEditLayerId !== selectedLayer.id &&
              editingTextId !== selectedLayer.id && (
                <div
                  className="pointer-events-none absolute"
                  style={{
                    left: selectedLayer.x * effectiveScale,
                    top: selectedLayer.y * effectiveScale,
                    width: selectedLayer.width * effectiveScale,
                    height: selectedLayer.height * effectiveScale,
                    transform: `rotate(${selectedLayer.rotation}deg)`,
                    transformOrigin: 'center center',
                  }}
                >
                  <div
                    className={`absolute inset-0 border ${
                      tool === 'transform'
                        ? 'border-sky-400 shadow-[0_0_0_1px_rgba(0,0,0,0.5)]'
                        : 'border-[#E5A93C] shadow-[0_0_0_1px_rgba(0,0,0,0.45)]'
                    }`}
                  />

                  {!selectedLayer.locked && (
                    <>
                      <div className="absolute -top-6 left-1/2 -translate-x-1/2 flex flex-col items-center">
                        <div
                          onPointerDown={(e) => beginRotate(e, selectedLayer)}
                          className="pointer-events-auto w-3 h-3 rounded-full bg-[#E5A93C] border border-[#0D0D0F] cursor-grab active:cursor-grabbing shadow"
                        />
                        <div className="w-px h-3 bg-[#E5A93C]" />
                      </div>

                      {(
                        [
                          ['nw', '-top-1 -left-1 cursor-nwse-resize'],
                          ['n', '-top-1 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                          ['ne', '-top-1 -right-1 cursor-nesw-resize'],
                          ['e', 'top-1/2 -translate-y-1/2 -right-1 cursor-ew-resize'],
                          ['se', '-bottom-1 -right-1 cursor-nwse-resize'],
                          ['s', '-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                          ['sw', '-bottom-1 -left-1 cursor-nesw-resize'],
                          ['w', 'top-1/2 -translate-y-1/2 -left-1 cursor-ew-resize'],
                        ] as Array<[HandleDir, string]>
                      ).map(([dir, posClass]) => (
                        <div
                          key={dir}
                          onPointerDown={(e) => beginResize(e, selectedLayer, dir)}
                          className={`pointer-events-auto absolute w-2.5 h-2.5 bg-white border border-[#0D0D0F] rounded-[1px] ${posClass}`}
                        />
                      ))}
                    </>
                  )}

                  <div className="absolute -bottom-5 left-0 px-1.5 py-0.5 bg-[#0D0D0F]/90 border border-[#E5A93C]/50 text-[9px] font-mono-tabular text-[#E5A93C] whitespace-nowrap rounded-[2px]">
                    {selectedLayerIds.length > 1
                      ? `${selectedLayerIds.length} layers selected`
                      : selectedLayer.type === 'clip_box' && selectedLayer.clippedPhoto
                      ? `${selectedLayer.clippedPhoto.photoName} (${selectedLayer.name})`
                      : selectedLayer.name}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Inner Photo Pan/Zoom Floating HUD (works for BOTH clip_box photos AND images clipped above Brushed layers!) */}
          {cropLayer && (cropLayer.clippedPhoto || (cropLayer.type === 'image' && cropLayer.imageSrc)) && (() => {
            const isClipBoxCrop = Boolean(cropLayer.clippedPhoto);
            const activeCrop = isClipBoxCrop
              ? {
                  name: cropLayer.clippedPhoto!.photoName,
                  scale: cropLayer.clippedPhoto!.scale,
                  fitMode: cropLayer.clippedPhoto!.fitMode,
                  flipX: cropLayer.clippedPhoto!.flipX,
                }
              : {
                  name: cropLayer.name,
                  scale: cropLayer.imageCrop?.scale ?? 1,
                  fitMode: cropLayer.imageCrop?.fitMode || 'cover',
                  flipX: cropLayer.flipX,
                };
            const updateCropPatch = (
              patch: Partial<{ scale: number; panX: number; panY: number; fitMode: 'cover' | 'contain'; flipX: boolean }>,
              commit: boolean
            ) => {
              if (isClipBoxCrop) {
                const shouldUnlock =
                  patch.fitMode !== undefined ||
                  patch.scale !== undefined ||
                  patch.panX === 0 ||
                  patch.panY === 0;
                onUpdateLayer(
                  cropLayer.id,
                  {
                    clippedPhoto: {
                      ...cropLayer.clippedPhoto!,
                      ...patch,
                      ...(shouldUnlock ? { lockedRect: undefined } : {}),
                    },
                  },
                  commit
                );
              } else {
                const { flipX, ...rest } = patch;
                const cur = cropLayer.imageCrop || {
                  scale: 1,
                  panX: 0,
                  panY: 0,
                  fitMode: 'cover' as const,
                };
                onUpdateLayer(
                  cropLayer.id,
                  {
                    ...(flipX !== undefined ? { flipX } : {}),
                    imageCrop: { ...cur, ...rest },
                  },
                  commit
                );
              }
            };
            return (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-2 bg-[#1B1B1E]/95 border border-sky-400/50 rounded-md shadow-2xl backdrop-blur-sm z-30"
              >
                <div className="flex items-center gap-1.5 text-xs text-sky-300 font-medium whitespace-nowrap">
                  <Move className="w-3.5 h-3.5" />
                  <span className="max-w-[160px] truncate">{activeCrop.name}</span>
                </div>
                <div className="h-4 w-px bg-white/10" />
                <div className="flex items-center gap-2">
                  <ZoomIn className="w-3.5 h-3.5 text-zinc-400" />
                  <input
                    type="range"
                    min={0.5}
                    max={3.5}
                    step={0.02}
                    value={activeCrop.scale}
                    onChange={(e) => updateCropPatch({ scale: parseFloat(e.target.value) }, false)}
                    onMouseUp={onCommitHistory}
                    className="studio-slider w-24"
                  />
                  <span className="text-[11px] font-mono-tabular text-zinc-200 w-10 text-right">
                    {Math.round(activeCrop.scale * 100)}%
                  </span>
                </div>
                <button
                  onClick={() =>
                    updateCropPatch(
                      {
                        fitMode: activeCrop.fitMode === 'cover' ? 'contain' : 'cover',
                        scale: 1,
                        panX: 0,
                        panY: 0,
                      },
                      true
                    )
                  }
                  className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-200 bg-white/8 hover:bg-white/14 rounded whitespace-nowrap"
                >
                  <Maximize2 className="w-3 h-3" />
                  {activeCrop.fitMode === 'cover' ? 'Fill Cover' : 'Fit Inside Box'}
                </button>
                <button
                  onClick={() => updateCropPatch({ flipX: !activeCrop.flipX }, true)}
                  className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10"
                  title="Flip Photo Horizontal"
                >
                  <FlipHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => updateCropPatch({ scale: 1, panX: 0, panY: 0 }, true)}
                  className="flex items-center gap-1 px-2 py-1 text-xs text-zinc-300 hover:text-white hover:bg-white/10 rounded whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
                <button
                  onClick={() => onEnterCropEdit(null)}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-sky-500 text-zinc-950 rounded hover:bg-sky-400 whitespace-nowrap"
                >
                  <Check className="w-3 h-3" />
                  Done
                </button>
              </div>
            );
          })()}

          {/* Photoshop-style Live Circular Brush / Eraser Cursor (zero React re-renders!) */}
          {isPaintTool && !isSpaceHeld && (
            <div
              ref={brushCursorRef}
              className="pointer-events-none fixed left-0 top-0 z-50 rounded-full flex items-center justify-center"
              style={{
                width: Math.max(6, brushSettings.size * effectiveScale),
                height: Math.max(6, brushSettings.size * effectiveScale),
                border:
                  tool === 'eraser'
                    ? '1.5px dashed rgba(255,255,255,0.95)'
                    : '1px solid rgba(255,255,255,0.95)',
                boxShadow: '0 0 0 1px rgba(0,0,0,0.85), inset 0 0 0 1px rgba(0,0,0,0.4)',
                opacity: 0,
                willChange: 'transform',
              }}
            >
              {(brushSettings.hardness < 96 || brushSettings.feather > 5) && (
                <div
                  className="rounded-full border border-dashed border-white/55"
                  style={{
                    width: `${Math.max(
                      10,
                      Math.round((brushSettings.hardness / 100) * (1 - brushSettings.feather / 135) * 100)
                    )}%`,
                    height: `${Math.max(
                      10,
                      Math.round((brushSettings.hardness / 100) * (1 - brushSettings.feather / 135) * 100)
                    )}%`,
                  }}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
