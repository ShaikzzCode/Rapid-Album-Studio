export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type LayerType = 'background' | 'clip_box' | 'image' | 'text' | 'brush';

export type ClipOrientation = 'portrait' | 'landscape';

export type ToolMode = 'move' | 'brush' | 'eraser' | 'transform' | 'text' | 'zoom';

export type MaskShape =
  | 'none'
  | 'rounded'
  | 'arch'
  | 'oval'
  | 'diamond'
  | 'vignette'
  | 'soft_edges';

export type StrokePosition = 'inside' | 'outside' | 'center';

export interface LayerStroke {
  enabled: boolean;
  width: number;
  color: string;
  position?: StrokePosition; // default 'inside'
}

export interface LayerColorOverlay {
  enabled: boolean;
  color: string;
  opacity: number; // 0..100
  blendMode: BlendMode;
}

export interface LayerShadow {
  enabled: boolean;
  blur: number;
  offsetX: number;
  offsetY: number;
  color: string;
  opacity: number;
}

export type BrushPresetId =
  | 'soft-round'
  | 'hard-round'
  | 'airbrush'
  | 'chalk'
  | 'splatter'
  | 'cloud'
  | 'grunge'
  | 'spray'
  | 'flat'
  | 'custom';

export interface CustomBrushTip {
  id: string;
  name: string;
  src: string; // data URL or object URL of PNG brush tip
}

export interface BrushSettings {
  size: number; // 1..800 px in work coords
  opacity: number; // 1..100 %
  hardness: number; // 0..100 % (real Photoshop inner opaque core)
  feather: number; // 0..100 % (extra outer falloff / edge softness)
  flow: number; // 1..100 %
  spacing: number; // 5..100 % dab spacing
  color: string; // default '#000000'
  presetId: BrushPresetId;
  customBrushId?: string;
  customBrushSrc?: string;
  customBrushName?: string;
  useCustomBrushColor: boolean; // true = tint PNG with brush color, false = use PNG as-is
}

export interface BrushStrokePath {
  id: string;
  points: Array<{ x: number; y: number }>;
  size: number; // 1..800
  opacity: number; // 0..1
  hardness?: number; // 0..100
  feather: number; // 0..100
  flow?: number; // 0..1
  spacing?: number; // 5..100
  color: string;
  isEraser?: boolean;
  presetId?: BrushPresetId;
  customBrushSrc?: string;
  useCustomBrushColor?: boolean;
}

export interface ThemeColors {
  bg: string;
  panel: string;
  panelAlt: string;
  panelElevated: string;
  canvasBg: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  dot: string;
}

export interface StudioThemeDef {
  id: string;
  label: string;
  desc: string;
  colors: ThemeColors;
  isCustom?: boolean;
}

export type AppThemeId = string;

export interface StudioDefaultPaths {
  layouts: string;
  psdTemplates: string;
  masks: string;
  backgrounds: string;
  stickers: string;
  overlays: string;
}

export interface StudioSettings {
  theme: AppThemeId;
  customThemes?: StudioThemeDef[];
  customColors?: ThemeColors;
  useCustomColors?: boolean;
  defaultPaths: StudioDefaultPaths;
}

export interface CopiedLayerStyle {
  opacity: number;
  blendMode: BlendMode;
  cornerRadius: number;
  maskShape: MaskShape;
  stroke: LayerStroke;
  shadow: LayerShadow;
  colorOverlay?: LayerColorOverlay;
  shapeFillColor?: string;
}

export interface GuideLine {
  id: string;
  orientation: 'v' | 'h';
  position: number; // logical workWidth or workHeight coordinate
  locked?: boolean;
}

export interface HueSaturationAdjustment {
  hue: number; // -180..180
  saturation: number; // -100..100
  lightness: number; // -100..100
  colorize?: boolean;
}

export interface ClippedPhotoState {
  photoId: string;
  photoName: string; // ALWAYS preserves exact original filename
  src: string;
  naturalWidth: number;
  naturalHeight: number;
  scale: number; // 1 = fit, >1 = zoom
  panX: number;
  panY: number;
  flipX: boolean;
  flipY: boolean;
  isSmartObject: boolean;
  fitMode: 'width' | 'contain' | 'cover'; // 'width' = fit by box width, NEVER crop!
  lockedRect?: {
    x: number;
    y: number;
    width: number;
    height: number;
  }; // Unlinked sheet-space photo bounds so resizing the box does NOT resize the photo!
}

export interface AlbumLayer {
  id: string;
  name: string;
  type: LayerType;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  opacity: number; // 0..100
  blendMode: BlendMode;
  visible: boolean;
  locked: boolean;
  isClippingMask: boolean;
  isSmartObject?: boolean;
  flipX: boolean;
  flipY: boolean;
  cornerRadius: number; // px in work coords (0..220)
  stroke: LayerStroke;
  shadow: LayerShadow;
  colorOverlay?: LayerColorOverlay; // Real Photoshop Color Overlay effect!
  hueSat?: HueSaturationAdjustment; // Real Photoshop Ctrl+U Hue/Saturation adjustment!
  isShapeLayer?: boolean; // True for PSD vector/shape layers & editable boxes
  shapeFillColor?: string;
  maskShape: MaskShape;
  maskUrl?: string;
  originalShapeSrc?: string; // Untouched original PSD clip_box artwork/mask pixels!
  psdLayerKey?: string; // Matches layer back to untouched original PSD on export
  sourcePsdId?: string; // Source layout PSD ID in originalPsdBufferCache (Convert to Layers)
  psdGroupPath?: string[]; // Exact nested PSD folder hierarchy (e.g. ['Left Side', 'Photos'])
  bgModified?: boolean; // Tracks if user changed background image/color on a loaded PSD
  hasEffects?: boolean; // True when original PSD layer had Photoshop fx (stroke/shadow/glow)
  effectsSummary?: string; // Short fx badge hint (e.g. 'Stroke, Shadow, Color Overlay')
  effectsModified?: boolean; // True only when user explicitly edited stroke/shadow/colorOverlay
  shapeModified?: boolean; // True when user edited shape geometry, fill, radius, or maskShape
  hasLayerMask?: boolean; // Photoshop-style reveal/hide layer mask
  maskModified?: boolean; // True only when user explicitly added or painted a layer mask
  layerMaskInverted?: boolean; // true = Alt+Mask (black hide-all mask; paint white to reveal!)
  maskBrushStrokes?: BrushStrokePath[]; // black strokes hide, white strokes reveal
  photoMask?: {
    enabled: boolean;
    inverted: boolean;
    strokes: BrushStrokePath[];
    modified?: boolean;
  }; // Independent mask strictly for clippedPhoto inside clip_box (leaves box/shape visible!)

  // Background props
  bgColor?: string;
  bgGradient?: string;
  bgImageSrc?: string;

  // Image / sticker / overlay props
  imageSrc?: string;
  sourcePhotoId?: string;
  assetCategory?: AssetCategory;
  naturalWidth?: number;
  naturalHeight?: number;
  imageCrop?: {
    scale: number;
    panX: number;
    panY: number;
    fitMode: 'cover' | 'contain';
  };

  // Clip box props
  slotOrientation?: ClipOrientation;
  clippedPhoto?: ClippedPhotoState | null;
  boxFillColor?: string;

  // Brush layer props
  brushStrokes?: BrushStrokePath[];

  // Text props
  textContent?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: 'normal' | 'italic';
  textColor?: string;
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  lineHeight?: number;
}

export interface SheetSpec {
  id: string;
  label: string;
  widthInches: number;
  heightInches: number;
  dpi: number;
  workWidth: number;
  workHeight: number;
}

export interface AlbumSheet {
  id: string;
  title: string;
  spec: SheetSpec;
  layers: AlbumLayer[]; // bottom-to-top order (Photoshop stack)
  guides: GuideLine[];
  templateId?: string;
}

export interface PhotoItem {
  id: string;
  name: string;
  src: string; // full-res URL (objectURL or /api/fs/file)
  thumbnailSrc: string; // fast 240px cached thumbnail!
  width: number;
  height: number;
  isPortrait: boolean;
  isHighlight: boolean; // contains "big" or "highlight" case-insensitive
  size: number;
  lastModified: number;
  handle?: FileSystemFileHandle;
  file?: File;
  serverDir?: string;
}

export interface TemplateSlotMeta {
  id: string;
  name: string;
  orientation: ClipOrientation;
  x: number;
  y: number;
  width: number;
  height: number;
  area: number;
  rotation?: number;
  maskShape?: MaskShape;
}

export interface PsdTemplateItem {
  id: string;
  name: string;
  portraitCount: number; // RAPID_CLIP_BOX_V
  landscapeCount: number; // RAPID_CLIP_BOX (excluding _V)
  totalSlots: number;
  width: number;
  height: number;
  slots: TemplateSlotMeta[];
  thumbnailUrl?: string;
  source: 'local' | 'server';
  handle?: FileSystemFileHandle;
  file?: File;
  fileUrl?: string;
  serverDir?: string;
  categoryLabel?: string;
}

export type AssetCategory = 'backgrounds' | 'stickers' | 'masks' | 'overlays';

export interface StudioAsset {
  id: string;
  name: string;
  category: AssetCategory;
  src: string;
  maskShape?: MaskShape;
  bgColor?: string;
  bgGradient?: string;
  defaultBlendMode?: BlendMode;
  defaultOpacity?: number;
  defaultWidth?: number;
  defaultHeight?: number;
  isLocal?: boolean;
}

export interface ContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  layerId: string | null;
  stackedLayerIds: string[]; // all layers under right-click cursor top-to-bottom
}

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export type LayoutPlacement = 'left' | 'right' | 'center';
