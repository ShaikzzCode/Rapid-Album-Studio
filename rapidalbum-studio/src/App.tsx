/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlbumLayer,
  AlbumSheet,
  AssetCategory,
  BrushSettings,
  BrushStrokePath,
  ContextMenuState,
  CopiedLayerStyle,
  CustomBrushTip,
  HueSaturationAdjustment,
  LayerColorOverlay,
  LayoutPlacement,
  PhotoItem,
  PsdTemplateItem,
  SheetSpec,
  StudioAsset,
  StudioSettings,
  ToastNotice,
  ToolMode,
} from './types/album';
import {
  BUILTIN_ASSETS,
  createBaseBackgroundLayer,
  createTextLayer,
  DEFAULT_LAYER_STYLE,
  SHEET_SPECS,
} from './data/demoLibrary';
import {
  apiMoveFiles,
  apiPickFolder,
  apiScanImages,
  apiScanPsds,
  generateFastThumbnail,
  moveFilesToSubfolder,
  normalizeMaskImageToAlpha,
  readPhotosFromDirectory,
  readPhotosFromFileList,
} from './utils/fileSystem';
import {
  assignPhotosToLayers,
  buildSheetPsdBuffer,
  exportSheetToJpg,
  indexLocalPsdFile,
  loadLayoutPsdAsLayers,
  loadPsdTemplateToLayers,
  renderBrushStrokesToContext,
} from './utils/psdEngine';
import { computeBrushLayerBounds } from './utils/brushEngine';
import { TopToolbar } from './components/TopToolbar';
import { LeftToolRail } from './components/LeftToolRail';
import { CanvasEditor } from './components/CanvasEditor';
import { TemplatePanel } from './components/TemplatePanel';
import { LayersPanel } from './components/LayersPanel';
import { BottomDock } from './components/BottomDock';
import {
  SettingsModal,
  applyThemeColors,
  resolveActiveThemeColors,
} from './components/SettingsModal';
import { ContextMenu, ContextMenuAction } from './components/ContextMenu';
import { FolderBrowserModal } from './components/FolderBrowserModal';
import { SheetSizeModal } from './components/SheetSizeModal';
import { BrushSettingsPopup } from './components/BrushSettingsPopup';
import { ExportPsdModal } from './components/ExportPsdModal';
import { HueSaturationModal } from './components/HueSaturationModal';

function createBlankSheet(id = `sheet-${Date.now()}`, title = 'Spread 01'): AlbumSheet {
  const defaultSpec = SHEET_SPECS[0]; // 36x12 in @ 250 DPI
  return {
    id,
    title,
    spec: defaultSpec,
    layers: [createBaseBackgroundLayer(defaultSpec.workWidth, defaultSpec.workHeight, '#ffffff')],
    guides: [],
  };
}

function isUntouchedBlankSheet(s: AlbumSheet): boolean {
  return !s.templateId && s.layers.length === 1 && s.layers[0].type === 'background' && !s.layers[0].bgModified;
}

function dedupeByName(items: PsdTemplateItem[]): PsdTemplateItem[] {
  const seen = new Set<string>();
  const out: PsdTemplateItem[] = [];
  for (const item of items) {
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function insertAboveSelected(
  layers: AlbumLayer[],
  toInsert: AlbumLayer[],
  primaryId: string | null
): AlbumLayer[] {
  if (toInsert.length === 0) return layers;
  if (!primaryId) return [...layers, ...toInsert];
  const idx = layers.findIndex((l) => l.id === primaryId);
  if (idx === -1) return [...layers, ...toInsert];
  const next = [...layers];
  next.splice(idx + 1, 0, ...toInsert);
  return next;
}

function shallowCloneSheet(s: AlbumSheet): AlbumSheet {
  return {
    ...s,
    guides: s.guides.map((g) => ({ ...g })),
    layers: s.layers.map((l) => ({
      ...l,
      stroke: { ...l.stroke },
      shadow: { ...l.shadow },
      colorOverlay: l.colorOverlay ? { ...l.colorOverlay } : undefined,
      clippedPhoto: l.clippedPhoto ? { ...l.clippedPhoto } : l.clippedPhoto,
    })),
  };
}

export default function App() {
  // Multi-PSD open document tabs (Photoshop-style)
  const [docs, setDocs] = useState<AlbumSheet[]>(() => [createBlankSheet('sheet-1', 'Spread 01')]);
  const [activeDocId, setActiveDocId] = useState<string>('sheet-1');
  const activeDocIdRef = useRef(activeDocId);
  useEffect(() => {
    activeDocIdRef.current = activeDocId;
  }, [activeDocId]);

  const sheet = useMemo(
    () => docs.find((d) => d.id === activeDocId) || docs[0],
    [docs, activeDocId]
  );

  const setSheet = useCallback((nextOrUpdater: AlbumSheet | ((prev: AlbumSheet) => AlbumSheet)) => {
    const targetId = activeDocIdRef.current;
    setDocs((prev) =>
      prev.map((d) => {
        if (d.id !== targetId) return d;
        return typeof nextOrUpdater === 'function' ? nextOrUpdater(d) : nextOrUpdater;
      })
    );
  }, []);

  const [historyPast, setHistoryPast] = useState<AlbumSheet[]>([]);
  const [historyFuture, setHistoryFuture] = useState<AlbumSheet[]>([]);
  const latestSheetRef = useRef(sheet);
  const historySnapshotRef = useRef<AlbumSheet | null>(null);
  useEffect(() => {
    latestSheetRef.current = sheet;
  }, [sheet]);

  // NO DEMO IMAGES, NO DEMO PSDs — user loads local folders!
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const photosRef = useRef<PhotoItem[]>(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());
  const [manualUsedIds, setManualUsedIds] = useState<Set<string>>(new Set());
  const [manualUnusedIds, setManualUnusedIds] = useState<Set<string>>(new Set());
  const lastClickedPhotoIdRef = useRef<string | null>(null);
  const [clipAsSmartObject, setClipAsSmartObject] = useState(true);

  const [templates, setTemplates] = useState<PsdTemplateItem[]>([]);
  const [layouts, setLayouts] = useState<PsdTemplateItem[]>([]);
  const [layoutPlacement, setLayoutPlacement] = useState<LayoutPlacement>('left');
  const [assets, setAssets] = useState<StudioAsset[]>(() => BUILTIN_ASSETS);

  // Photoshop Tools & View State
  const [tool, setTool] = useState<ToolMode>('move');
  const [brushSettings, setBrushSettings] = useState<BrushSettings>({
    size: 45,
    opacity: 100,
    hardness: 20,
    feather: 55,
    flow: 80,
    spacing: 14,
    color: '#000000', // default black (also hides Layer Mask areas!)
    presetId: 'soft-round',
    useCustomBrushColor: true,
  });
  const [customBrushes, setCustomBrushes] = useState<CustomBrushTip[]>([]);
  const [brushPopup, setBrushPopup] = useState<{ open: boolean; x: number; y: number }>({
    open: false,
    x: 240,
    y: 160,
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studioSettings, setStudioSettings] = useState<StudioSettings>(() => {
    const fallback: StudioSettings = {
      theme: 'dark-studio',
      defaultPaths: {
        layouts: '',
        psdTemplates: '',
        masks: '',
        backgrounds: '',
        stickers: '',
        overlays: '',
      },
    };
    try {
      const raw = localStorage.getItem('rapidalbum_studio_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          theme: parsed.theme || 'dark-studio',
          defaultPaths: { ...fallback.defaultPaths, ...(parsed.defaultPaths || {}) },
          customThemes: Array.isArray(parsed.customThemes) ? parsed.customThemes : [],
          customColors: parsed.customColors || undefined,
          useCustomColors: Boolean(parsed.useCustomColors),
        };
      }
    } catch {
      // ignore
    }
    return fallback;
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', studioSettings.theme);
    applyThemeColors(resolveActiveThemeColors(studioSettings));
  }, [studioSettings]);

  const [copiedStyle, setCopiedStyle] = useState<CopiedLayerStyle | null>(null);
  const autoLoadedDefaultsRef = useRef(false);

  // Multi-layer selection + independent clipped photo vs placeholder box target!
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [selectedClipTarget, setSelectedClipTarget] = useState<'slot' | 'photo'>('slot');
  const lastClickedLayerIdRef = useRef<string | null>(null);
  const primarySelectedLayerId = selectedLayerIds[selectedLayerIds.length - 1] || null;

  const [cropEditLayerId, setCropEditLayerId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(true); // Ctrl+H toggles!
  const [showRulers, setShowRulers] = useState(true);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [zoomPercent, setZoomPercent] = useState(75);
  const [sheetSizeOpen, setSheetSizeOpen] = useState(false);
  const [sheetModalMode, setSheetModalMode] = useState<'resize' | 'new'>('resize');

  // Local folder handles (Express server path OR browser FileSystemDirectoryHandle)
  const [serverPhotosDir, setServerPhotosDir] = useState<string | null>(null);
  const [photoDirHandle, setPhotoDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const [photoFolderName, setPhotoFolderName] = useState<string | null>(null);
  const [psdFolderName, setPsdFolderName] = useState<string | null>(null);
  const [layoutsFolderName, setLayoutsFolderName] = useState<string | null>(null);
  const [isIndexingPsd, setIsIndexingPsd] = useState(false);
  const [isIndexingLayouts, setIsIndexingLayouts] = useState(false);
  const [indexProgress, setIndexProgress] = useState<{ done: number; total: number } | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const [isExporting, setIsExporting] = useState<'psd' | 'jpg' | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportDir, setExportDir] = useState<string>(() => {
    try {
      return localStorage.getItem('rapidalbum_export_dir') || '';
    } catch {
      return '';
    }
  });

  const [hueSatModal, setHueSatModal] = useState<{
    open: boolean;
    layerId: string | null;
    orig: HueSaturationAdjustment;
  }>({
    open: false,
    layerId: null,
    orig: { hue: 0, saturation: 0, lightness: 0, colorize: false },
  });

  const [folderModal, setFolderModal] = useState<{
    open: boolean;
    mode: 'photos' | 'psds' | 'layouts' | 'assets' | 'export';
    title: string;
    assetCategory?: AssetCategory;
  }>({ open: false, mode: 'photos', title: 'Select Folder' });

  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    visible: false,
    x: 0,
    y: 0,
    layerId: null,
    stackedLayerIds: [],
  });

  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const pushToast = useCallback(
    (message: string, tone: ToastNotice['tone'] = 'info') => {
      const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3200);
    },
    []
  );

  // Non-blocking lightweight thumbnail queue for BOTH local File AND server images (huge lag fix!)
  const processedThumbIdsRef = useRef<Set<string>>(new Set());
  const thumbQueueRunningRef = useRef(false);
  useEffect(() => {
    const pending = photos.filter(
      (p) => p.thumbnailSrc === p.src && !processedThumbIdsRef.current.has(p.id)
    );
    if (pending.length === 0 || thumbQueueRunningRef.current) return;
    thumbQueueRunningRef.current = true;

    let cancelled = false;
    (async () => {
      const batch = pending.slice(0, 3);
      const updates = new Map<string, { thumbnailSrc: string; width: number; height: number }>();
      for (const item of batch) {
        if (cancelled) break;
        processedThumbIdsRef.current.add(item.id);
        try {
          let blob: Blob | null = item.file || null;
          if (!blob && item.src) {
            const resp = await fetch(item.src);
            if (resp.ok) blob = await resp.blob();
          }
          if (blob && !cancelled) {
            const res = await generateFastThumbnail(blob, 220);
            updates.set(item.id, res);
          }
        } catch {
          // leave original src fallback
        }
      }
      if (!cancelled && updates.size > 0) {
        setPhotos((prev) =>
          prev.map((p) => {
            const u = updates.get(p.id);
            if (!u) return p;
            const w = p.width || u.width;
            const h = p.height || u.height;
            return {
              ...p,
              thumbnailSrc: u.thumbnailSrc,
              width: w,
              height: h,
              isPortrait: h > w,
            };
          })
        );
      }
      thumbQueueRunningRef.current = false;
    })();

    return () => {
      cancelled = true;
      thumbQueueRunningRef.current = false;
    };
  }, [photos]);

  const photosById = useMemo(() => {
    const map = new Map<string, PhotoItem>();
    for (const p of photos) map.set(p.id, p);
    return map;
  }, [photos]);

  const assetsById = useMemo(() => {
    const map = new Map<string, StudioAsset>();
    for (const a of assets) map.set(a.id, a);
    return map;
  }, [assets]);

  // Used photos = (auto-placed \ manualUnused) ∪ manualUsed
  const usedPhotoIds = useMemo(() => {
    const used = new Set<string>();
    for (const layer of sheet.layers) {
      if (layer.type === 'clip_box' && layer.clippedPhoto?.photoId) {
        used.add(layer.clippedPhoto.photoId);
      } else if (layer.type === 'image' && layer.sourcePhotoId) {
        used.add(layer.sourcePhotoId);
      }
    }
    manualUnusedIds.forEach((id) => used.delete(id));
    manualUsedIds.forEach((id) => used.add(id));
    return used;
  }, [sheet.layers, manualUsedIds, manualUnusedIds]);

  const handleMarkPhotosUsed = useCallback(
    (ids: string[], used: boolean) => {
      if (used) {
        setManualUsedIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.add(id));
          return next;
        });
        setManualUnusedIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
      } else {
        setManualUnusedIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.add(id));
          return next;
        });
        setManualUsedIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
      }
      pushToast(`Marked ${ids.length} photo(s) as ${used ? 'USED' : 'NOT USED'}.`, 'info');
    },
    [pushToast]
  );

  const selectedCounts = useMemo(() => {
    let portrait = 0;
    let landscape = 0;
    for (const id of selectedPhotoIds) {
      const p = photosById.get(id);
      if (!p) continue;
      if (p.isPortrait) portrait++;
      else landscape++;
    }
    return { portrait, landscape };
  }, [selectedPhotoIds, photosById]);

  const selectedLayer = useMemo(
    () => sheet.layers.find((l) => l.id === primarySelectedLayerId) || null,
    [sheet.layers, primarySelectedLayerId]
  );

  // History helpers using lightweight shallow cloning (no heavy structuredClone during drag!)
  const commitSnapshot = useCallback((snapshot: AlbumSheet) => {
    setHistoryPast((prev) => [...prev.slice(-49), shallowCloneSheet(snapshot)]);
    setHistoryFuture([]);
  }, []);

  const commitHistoryNow = useCallback(() => {
    if (historySnapshotRef.current) {
      commitSnapshot(historySnapshotRef.current);
      historySnapshotRef.current = null;
    }
  }, [commitSnapshot]);

  const mutateSheet = useCallback(
    (updater: (prev: AlbumSheet) => AlbumSheet, commitHistory = true) => {
      setSheet((prev) => {
        if (commitHistory) {
          setHistoryPast((past) => [...past.slice(-49), shallowCloneSheet(prev)]);
          setHistoryFuture([]);
          historySnapshotRef.current = null;
        } else if (!historySnapshotRef.current) {
          historySnapshotRef.current = shallowCloneSheet(prev);
        }
        return updater(prev);
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((future) => [shallowCloneSheet(latestSheetRef.current), ...future]);
      setSheet(previous);
      historySnapshotRef.current = null;
      return past.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setHistoryPast((past) => [...past, shallowCloneSheet(latestSheetRef.current)]);
      setSheet(next);
      historySnapshotRef.current = null;
      return future.slice(1);
    });
  }, []);

  // Multi-layer selection handlers
  const handleSelectLayerCanvas = useCallback(
    (id: string | null, mode: 'single' | 'toggle' = 'single') => {
      setSelectedClipTarget('slot');
      if (id === null) {
        setSelectedLayerIds([]);
        return;
      }
      setSelectedLayerIds((prev) => {
        if (mode === 'toggle') {
          if (prev.includes(id)) return prev.filter((x) => x !== id);
          return [...prev, id];
        }
        return [id];
      });
      lastClickedLayerIdRef.current = id;
    },
    []
  );

  const handleSelectLayerPanel = useCallback(
    (id: string, mode: 'single' | 'toggle' | 'range') => {
      setSelectedClipTarget('slot');
      setSelectedLayerIds((prev) => {
        if (mode === 'single') return [id];
        if (mode === 'toggle') {
          if (prev.includes(id)) return prev.filter((x) => x !== id);
          return [...prev, id];
        }
        if (mode === 'range' && lastClickedLayerIdRef.current) {
          const display = [...latestSheetRef.current.layers].reverse();
          const a = display.findIndex((l) => l.id === lastClickedLayerIdRef.current);
          const b = display.findIndex((l) => l.id === id);
          if (a !== -1 && b !== -1) {
            const [s, e] = a < b ? [a, b] : [b, a];
            const rangeIds = display.slice(s, e + 1).map((l) => l.id);
            return Array.from(new Set([...prev, ...rangeIds]));
          }
        }
        return [id];
      });
      lastClickedLayerIdRef.current = id;
    },
    []
  );

  const handleSelectClipPhoto = useCallback((slotId: string) => {
    setSelectedLayerIds([slotId]);
    setSelectedClipTarget('photo');
    lastClickedLayerIdRef.current = slotId;
  }, []);

  const isShapeAttrPatch = (patch: Partial<AlbumLayer>) =>
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined ||
    patch.rotation !== undefined ||
    patch.cornerRadius !== undefined ||
    patch.maskShape !== undefined ||
    patch.shapeFillColor !== undefined ||
    patch.boxFillColor !== undefined;

  const handleUpdateLayer = useCallback(
    (id: string, patch: Partial<AlbumLayer>, commitHistory = false) => {
      const markShape = isShapeAttrPatch(patch);
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === id
              ? {
                  ...l,
                  ...patch,
                  ...(markShape && l.type !== 'background' ? { shapeModified: true } : {}),
                }
              : l
          ),
        }),
        commitHistory
      );
    },
    [mutateSheet]
  );

  const handleMoveLayersBatch = useCallback(
    (moves: Array<{ id: string; x: number; y: number }>, commitHistory = false) => {
      const moveMap = new Map(moves.map((m) => [m.id, m]));
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            const m = moveMap.get(l.id);
            return m
              ? {
                  ...l,
                  x: m.x,
                  y: m.y,
                  ...(l.type !== 'background' ? { shapeModified: true } : {}),
                }
              : l;
          }),
        }),
        commitHistory
      );
    },
    [mutateSheet]
  );

  const handleUpdateSelectedLayers = useCallback(
    (patch: Partial<AlbumLayer>, commitHistory = false) => {
      if (selectedLayerIds.length === 0) return;
      const selSet = new Set(selectedLayerIds);
      const markShape = isShapeAttrPatch(patch);
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (!selSet.has(l.id)) return l;
            if (l.type === 'background' && patch.cornerRadius !== undefined) return l;
            return {
              ...l,
              ...patch,
              ...(markShape && l.type !== 'background' ? { shapeModified: true } : {}),
            };
          }),
        }),
        commitHistory
      );
    },
    [mutateSheet, selectedLayerIds]
  );

  const handleUpdateStroke = useCallback(
    (patch: Partial<AlbumLayer['stroke']>, commitHistory = false) => {
      if (selectedLayerIds.length === 0) return;
      const selSet = new Set(selectedLayerIds);
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            selSet.has(l.id) && l.type !== 'background'
              ? { ...l, stroke: { ...l.stroke, ...patch }, effectsModified: true }
              : l
          ),
        }),
        commitHistory
      );
    },
    [mutateSheet, selectedLayerIds]
  );

  const handleUpdateShadow = useCallback(
    (patch: Partial<AlbumLayer['shadow']>, commitHistory = false) => {
      if (selectedLayerIds.length === 0) return;
      const selSet = new Set(selectedLayerIds);
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            selSet.has(l.id) && l.type !== 'background'
              ? { ...l, shadow: { ...l.shadow, ...patch }, effectsModified: true }
              : l
          ),
        }),
        commitHistory
      );
    },
    [mutateSheet, selectedLayerIds]
  );

  const handleUpdateColorOverlay = useCallback(
    (patch: Partial<LayerColorOverlay>, commitHistory = false) => {
      if (selectedLayerIds.length === 0) return;
      const selSet = new Set(selectedLayerIds);
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (!selSet.has(l.id)) return l;
            const base: LayerColorOverlay = l.colorOverlay || {
              enabled: false,
              color: '#e5a93c',
              opacity: 100,
              blendMode: 'normal',
            };
            return { ...l, colorOverlay: { ...base, ...patch }, effectsModified: true };
          }),
        }),
        commitHistory
      );
    },
    [mutateSheet, selectedLayerIds]
  );

  const handleReorderLayer = useCallback(
    (sourceId: string, targetId: string) => {
      mutateSheet((prev) => {
        const layers = [...prev.layers];
        const fromIdx = layers.findIndex((l) => l.id === sourceId);
        const toIdx = layers.findIndex((l) => l.id === targetId);
        if (fromIdx === -1 || toIdx === -1 || layers[fromIdx].type === 'background') return prev;
        const [moved] = layers.splice(fromIdx, 1);
        layers.splice(Math.max(1, toIdx), 0, moved);
        return { ...prev, layers };
      }, true);
    },
    [mutateSheet]
  );

  // Brush & Eraser stroke handler:
  // - Draws DIRECTLY onto selected normal layers (brush layers OR non-shape, non-smart-object image layers)
  // - Even after an image is clipped above a brushed layer, selecting it lets you keep brushing/erasing!
  // - Only creates a NEW Brush Layer (strictly ABOVE selected layer) when selected is Shape, Smart Object, Background, Text, or none.
  const handleAddBrushStroke = useCallback(
    (stroke: BrushStrokePath) => {
      mutateSheet((prev) => {
        const active = prev.layers.find((l) => l.id === primarySelectedLayerId);

        // Case 1: Selected layer is a Brush layer -> always draw/erase directly on it!
        if (active && active.type === 'brush' && !active.locked) {
          return {
            ...prev,
            layers: prev.layers.map((l) =>
              l.id === active.id
                ? { ...l, brushStrokes: [...(l.brushStrokes || []), stroke] }
                : l
            ),
          };
        }

        // Case 2: Selected layer is a normal raster Image layer (not Shape, not Smart Object) -> draw/erase directly on it!
        if (
          active &&
          active.type === 'image' &&
          !active.isShapeLayer &&
          !active.isSmartObject &&
          !active.locked
        ) {
          const cx = active.x + active.width / 2;
          const cy = active.y + active.height / 2;
          const rad = (-(active.rotation || 0) * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const localStroke: BrushStrokePath = {
            ...stroke,
            points: stroke.points.map((p) => {
              let tx = p.x;
              let ty = p.y;
              if (active.rotation) {
                const dx = p.x - cx;
                const dy = p.y - cy;
                tx = cx + dx * cos - dy * sin;
                ty = cy + dx * sin + dy * cos;
              }
              return { x: tx - active.x, y: ty - active.y };
            }),
          };
          return {
            ...prev,
            layers: prev.layers.map((l) =>
              l.id === active.id
                ? { ...l, brushStrokes: [...(l.brushStrokes || []), localStroke] }
                : l
            ),
          };
        }

        // Case 3: Shape layer, Smart Object, Background, Text, or nothing selected -> create NEW Brush layer strictly ABOVE selected!
        if (stroke.isEraser) return prev;
        const brushLayer: AlbumLayer = {
          id: `brush-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: 'Brush Layer',
          type: 'brush',
          x: 0,
          y: 0,
          width: prev.spec.workWidth,
          height: prev.spec.workHeight,
          ...DEFAULT_LAYER_STYLE,
          brushStrokes: [stroke],
        };
        setSelectedLayerIds([brushLayer.id]);
        setSelectedClipTarget('slot');
        return {
          ...prev,
          layers: insertAboveSelected(prev.layers, [brushLayer], primarySelectedLayerId),
        };
      }, true);
    },
    [mutateSheet, primarySelectedLayerId]
  );

  const handleAddMaskBrushStroke = useCallback(
    (layerId: string, stroke: BrushStrokePath, target: 'slot' | 'photo' = 'slot') => {
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== layerId) return l;
            if (target === 'photo' && l.type === 'clip_box' && l.clippedPhoto) {
              const pm = l.photoMask || { enabled: true, inverted: false, strokes: [] };
              return {
                ...l,
                photoMask: {
                  ...pm,
                  enabled: true,
                  modified: true,
                  strokes: [...pm.strokes, stroke],
                },
              };
            }
            return {
              ...l,
              hasLayerMask: true,
              maskModified: true,
              maskBrushStrokes: [...(l.maskBrushStrokes || []), stroke],
            };
          }),
        }),
        true
      );
    },
    [mutateSheet]
  );

  // Real Photoshop Layer Mask: Click = Reveal-All (White, brush black) | Alt+Click = Hide-All (Black, brush white)
  // Masks ONLY the targeted layer (when clipped photo is selected, hides ONLY the photo — box underneath stays visible!).
  const handleAddLayerMaskWithBrush = useCallback(
    (inverted = false) => {
      if (!primarySelectedLayerId) return;
      const target = sheet.layers.find((l) => l.id === primarySelectedLayerId);
      if (!target || target.type === 'background') return;

      if (target.type === 'clip_box' && target.clippedPhoto && selectedClipTarget === 'photo') {
        handleUpdateLayer(
          primarySelectedLayerId,
          {
            photoMask: {
              enabled: true,
              inverted,
              strokes: [],
              modified: true,
            },
          },
          true
        );
        setBrushSettings((prev) => ({ ...prev, color: inverted ? '#ffffff' : '#000000' }));
        setTool('brush');
        pushToast(
          inverted
            ? 'Photo Hide-All Mask (Alt+Mask) added — paint WHITE to reveal photo only!'
            : 'Photo Layer Mask added — paint BLACK to hide photo only!',
          'success'
        );
        return;
      }

      handleUpdateLayer(
        primarySelectedLayerId,
        {
          hasLayerMask: true,
          maskModified: true,
          layerMaskInverted: inverted,
          maskBrushStrokes: [],
        },
        true
      );
      setBrushSettings((prev) => ({ ...prev, color: inverted ? '#ffffff' : '#000000' }));
      setTool('brush');
      pushToast(
        inverted
          ? 'Hide-All Mask (Alt+Mask) added — paint WHITE to reveal!'
          : 'Layer Mask added — paint BLACK to hide, WHITE to reveal.',
        'success'
      );
    },
    [handleUpdateLayer, primarySelectedLayerId, pushToast, selectedClipTarget, sheet.layers]
  );

  const handleAddCustomBrushes = useCallback(
    (files: FileList) => {
      const pngs = Array.from(files).filter((f) => /\.png$/i.test(f.name) || f.type === 'image/png');
      if (pngs.length === 0) return;
      pngs.forEach((file) => {
        const reader = new FileReader();
        reader.onload = () => {
          const src = String(reader.result || '');
          if (!src) return;
          const id = `cbr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const cleanName = file.name.replace(/\.png$/i, '');
          setCustomBrushes((prev) => [...prev, { id, name: cleanName, src }]);
          setBrushSettings((prev) => ({
            ...prev,
            presetId: 'custom',
            customBrushId: id,
            customBrushSrc: src,
            customBrushName: cleanName,
          }));
        };
        reader.readAsDataURL(file);
      });
      pushToast(`Loaded ${pngs.length} PNG brush tip(s).`, 'success');
    },
    [pushToast]
  );

  const handleDeleteCustomBrush = useCallback((id: string) => {
    setCustomBrushes((prev) => prev.filter((b) => b.id !== id));
    setBrushSettings((prev) =>
      prev.customBrushId === id
        ? {
            ...prev,
            presetId: 'soft-round',
            customBrushId: undefined,
            customBrushSrc: undefined,
            customBrushName: undefined,
          }
        : prev
    );
  }, []);

  const handleSelectMaskTarget = useCallback(
    (layerId: string, target: 'slot' | 'photo') => {
      setSelectedLayerIds([layerId]);
      setSelectedClipTarget(target);
      lastClickedLayerIdRef.current = layerId;
      const l = sheet.layers.find((x) => x.id === layerId);
      const isInverted =
        target === 'photo' ? Boolean(l?.photoMask?.inverted) : Boolean(l?.layerMaskInverted);
      setBrushSettings((prev) => ({
        ...prev,
        color: isInverted ? '#ffffff' : '#000000',
      }));
      setTool('brush');
      pushToast(
        isInverted
          ? 'Mask active — paint WHITE to reveal (press X to toggle Black/White).'
          : 'Mask active — paint BLACK to hide (press X to toggle Black/White).',
        'info'
      );
    },
    [pushToast, sheet.layers]
  );

  const handleSaveStudioSettings = useCallback(
    (next: StudioSettings) => {
      setStudioSettings(next);
      document.documentElement.setAttribute('data-theme', next.theme);
      applyThemeColors(resolveActiveThemeColors(next));
      try {
        localStorage.setItem('rapidalbum_studio_settings', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      pushToast('Studio settings saved.', 'success');
    },
    [pushToast]
  );

  const handleNewEmptyLayer = useCallback(() => {
    const layer: AlbumLayer = {
      id: `brush-${Date.now()}`,
      name: `Layer ${sheet.layers.length}`,
      type: 'brush',
      x: 0,
      y: 0,
      width: sheet.spec.workWidth,
      height: sheet.spec.workHeight,
      ...DEFAULT_LAYER_STYLE,
      brushStrokes: [],
    };
    mutateSheet(
      (prev) => ({
        ...prev,
        layers: insertAboveSelected(prev.layers, [layer], primarySelectedLayerId),
      }),
      true
    );
    setSelectedLayerIds([layer.id]);
    setSelectedClipTarget('slot');
  }, [
    mutateSheet,
    primarySelectedLayerId,
    sheet.layers.length,
    sheet.spec.workHeight,
    sheet.spec.workWidth,
  ]);

  const handleAlignLayer = useCallback(
    (dir: 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom') => {
      if (selectedLayerIds.length === 0) return;
      const selSet = new Set(selectedLayerIds);
      mutateSheet((prev) => {
        const { workWidth, workHeight } = prev.spec;
        return {
          ...prev,
          layers: prev.layers.map((l) => {
            if (!selSet.has(l.id) || l.type === 'background') return l;
            if (dir === 'left') return { ...l, x: 0 };
            if (dir === 'centerH') return { ...l, x: Math.round((workWidth - l.width) / 2) };
            if (dir === 'right') return { ...l, x: workWidth - l.width };
            if (dir === 'top') return { ...l, y: 0 };
            if (dir === 'centerV') return { ...l, y: Math.round((workHeight - l.height) / 2) };
            if (dir === 'bottom') return { ...l, y: workHeight - l.height };
            return l;
          }),
        };
      }, true);
    },
    [mutateSheet, selectedLayerIds]
  );

  const handleAddTextLayer = useCallback(() => {
    const newLayer = createTextLayer(
      'Text Layer',
      'Your Text',
      Math.round(sheet.spec.workWidth / 2 - 210),
      Math.round(sheet.spec.workHeight / 2 - 40),
      420,
      80,
      { fontSize: 48, textColor: '#18181b' }
    );
    mutateSheet(
      (prev) => ({
        ...prev,
        layers: insertAboveSelected(prev.layers, [newLayer], primarySelectedLayerId),
      }),
      true
    );
    setSelectedLayerIds([newLayer.id]);
    setSelectedClipTarget('slot');
    setTool('text');
  }, [mutateSheet, primarySelectedLayerId, sheet.spec.workHeight, sheet.spec.workWidth]);

  const handleAddClipBox = useCallback(
    (orientation: 'portrait' | 'landscape') => {
      const w = orientation === 'portrait' ? 240 : 380;
      const h = orientation === 'portrait' ? 360 : 250;
      const count = sheet.layers.filter((l) => l.type === 'clip_box').length + 1;
      const layer: AlbumLayer = {
        id: `slot-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: orientation === 'portrait' ? `RAPID_CLIP_BOX_V_${count}` : `RAPID_CLIP_BOX_${count}`,
        type: 'clip_box',
        x: Math.round(sheet.spec.workWidth / 2 - w / 2),
        y: Math.round(sheet.spec.workHeight / 2 - h / 2),
        width: w,
        height: h,
        ...DEFAULT_LAYER_STYLE,
        slotOrientation: orientation,
        isShapeLayer: true,
        shapeFillColor: '#25252b',
        boxFillColor: '#25252b',
        clippedPhoto: null,
      };
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: insertAboveSelected(prev.layers, [layer], primarySelectedLayerId),
        }),
        true
      );
      setSelectedLayerIds([layer.id]);
      setSelectedClipTarget('slot');
      pushToast(`Added ${orientation} placeholder (${layer.name})`, 'success');
    },
    [
      mutateSheet,
      primarySelectedLayerId,
      pushToast,
      sheet.layers,
      sheet.spec.workHeight,
      sheet.spec.workWidth,
    ]
  );

  // Left Toolbar Decor Box Layer — ALWAYS named literally "Decor" (never Decor1, Decor2...)!
  const handleAddDecorBox = useCallback(() => {
    const w = 320;
    const h = 240;
    const layer: AlbumLayer = {
      id: `decor-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: 'Decor',
      type: 'image',
      x: Math.round(sheet.spec.workWidth / 2 - w / 2),
      y: Math.round(sheet.spec.workHeight / 2 - h / 2),
      width: w,
      height: h,
      ...DEFAULT_LAYER_STYLE,
      isShapeLayer: true,
      shapeFillColor: '#e5a93c',
      boxFillColor: '#e5a93c',
    };
    mutateSheet(
      (prev) => ({
        ...prev,
        layers: insertAboveSelected(prev.layers, [layer], primarySelectedLayerId),
      }),
      true
    );
    setSelectedLayerIds([layer.id]);
    setSelectedClipTarget('slot');
    pushToast('Added Decor layer above selected layer.', 'success');
  }, [mutateSheet, primarySelectedLayerId, pushToast, sheet.spec.workHeight, sheet.spec.workWidth]);

  const handleSwitchDoc = useCallback((id: string) => {
    setActiveDocId(id);
    setHistoryPast([]);
    setHistoryFuture([]);
    historySnapshotRef.current = null;
    setSelectedLayerIds([]);
    setSelectedClipTarget('slot');
    setCropEditLayerId(null);
  }, []);

  const handleCreateNewEmptyPsd = useCallback(
    (title: string, spec: SheetSpec, bgColor: string) => {
      const blank: AlbumSheet = {
        id: `sheet-${Date.now()}`,
        title,
        spec,
        layers: [createBaseBackgroundLayer(spec.workWidth, spec.workHeight, bgColor)],
        guides: [],
      };
      setDocs((prev) => {
        if (prev.length === 1 && isUntouchedBlankSheet(prev[0])) return [blank];
        return [...prev, blank];
      });
      setActiveDocId(blank.id);
      setHistoryPast([]);
      setHistoryFuture([]);
      historySnapshotRef.current = null;
      setSelectedLayerIds([]);
      setSelectedClipTarget('slot');
      setCropEditLayerId(null);
      setZoomMode('fit');
      pushToast(
        `Created empty PSD "${title}" (${spec.widthInches}×${spec.heightInches} in @ ${spec.dpi} DPI)`,
        'success'
      );
    },
    [pushToast]
  );

  // Close specific PSD tab and revoke its temporary blob URLs!
  const handleCloseDoc = useCallback(
    (docId: string) => {
      setDocs((prev) => {
        const closing = prev.find((d) => d.id === docId);
        if (closing) {
          const activePhotoSrcs = new Set(photosRef.current.map((p) => p.src));
          for (const l of closing.layers) {
            for (const u of [l.imageSrc, l.originalShapeSrc, l.bgImageSrc]) {
              if (u && u.startsWith('blob:') && !activePhotoSrcs.has(u)) {
                try {
                  URL.revokeObjectURL(u);
                } catch {
                  // ignore
                }
              }
            }
          }
        }
        const remaining = prev.filter((d) => d.id !== docId);
        if (remaining.length === 0) {
          const fresh = createBlankSheet(`sheet-${Date.now()}`, 'Spread 01');
          setActiveDocId(fresh.id);
          return [fresh];
        }
        if (activeDocIdRef.current === docId) {
          setActiveDocId(remaining[remaining.length - 1].id);
        }
        return remaining;
      });
      setHistoryPast([]);
      setHistoryFuture([]);
      historySnapshotRef.current = null;
      setSelectedLayerIds([]);
      setSelectedClipTarget('slot');
      setCropEditLayerId(null);
      setZoomMode('fit');
    },
    []
  );

  const handleAddStandaloneMaskLayer = useCallback(
    (
      shape: AlbumLayer['maskShape'] = 'rounded',
      maskName = 'Mask Frame',
      maskUrl?: string,
      w = 420,
      h = 320,
      x?: number,
      y?: number
    ) => {
      const layer: AlbumLayer = {
        id: `slot-mask-${Date.now()}`,
        name: maskName,
        type: 'clip_box',
        x: Math.round((x ?? sheet.spec.workWidth / 2) - w / 2),
        y: Math.round((y ?? sheet.spec.workHeight / 2) - h / 2),
        width: w,
        height: h,
        ...DEFAULT_LAYER_STYLE,
        slotOrientation: h > w ? 'portrait' : 'landscape',
        isShapeLayer: true,
        shapeFillColor: maskUrl ? '#32323c' : '#25252b',
        maskShape: maskUrl ? 'none' : shape,
        maskUrl,
        boxFillColor: maskUrl ? '#32323c' : '#25252b',
        clippedPhoto: null,
      };
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: insertAboveSelected(prev.layers, [layer], primarySelectedLayerId),
        }),
        true
      );
      setSelectedLayerIds([layer.id]);
      setSelectedClipTarget('slot');
      pushToast(`Added ${maskName} — double-click any photo to clip inside.`, 'success');
    },
    [mutateSheet, primarySelectedLayerId, pushToast, sheet.spec.workHeight, sheet.spec.workWidth]
  );

  const handleDuplicateSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    const selSet = new Set(selectedLayerIds);
    mutateSheet((prev) => {
      const nextLayers = [...prev.layers];
      const newIds: string[] = [];
      for (let i = nextLayers.length - 1; i >= 0; i--) {
        const orig = nextLayers[i];
        if (!selSet.has(orig.id) || orig.type === 'background') continue;
        const clone: AlbumLayer = {
          ...shallowCloneSheet({ ...prev, layers: [orig] }).layers[0],
          id: `${orig.type}-${Math.random().toString(36).slice(2, 9)}`,
          name: `${orig.name} copy`,
          x: orig.x + 24,
          y: orig.y + 24,
        };
        nextLayers.splice(i + 1, 0, clone);
        newIds.push(clone.id);
      }
      if (newIds.length > 0) setSelectedLayerIds(newIds);
      return { ...prev, layers: nextLayers };
    }, true);
  }, [mutateSheet, selectedLayerIds]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    // Independent clipped photo delete: removes ONLY the photo, keeps the placeholder box!
    if (selectedClipTarget === 'photo' && selectedLayerIds.length === 1) {
      const slotId = selectedLayerIds[0];
      const target = latestSheetRef.current.layers.find((l) => l.id === slotId);
      if (target && target.type === 'clip_box' && target.clippedPhoto) {
        mutateSheet(
          (prev) => ({
            ...prev,
            layers: prev.layers.map((l) =>
              l.id === slotId ? { ...l, clippedPhoto: null } : l
            ),
          }),
          true
        );
        setSelectedClipTarget('slot');
        if (cropEditLayerId === slotId) setCropEditLayerId(null);
        pushToast(`Removed clipped photo from "${target.name}" (box kept).`, 'info');
        return;
      }
    }
    const selSet = new Set(selectedLayerIds);
    mutateSheet(
      (prev) => ({
        ...prev,
        layers: prev.layers.filter((l) => l.type === 'background' || !selSet.has(l.id)),
      }),
      true
    );
    setSelectedLayerIds([]);
    setSelectedClipTarget('slot');
    if (cropEditLayerId && selSet.has(cropEditLayerId)) setCropEditLayerId(null);
  }, [cropEditLayerId, mutateSheet, pushToast, selectedClipTarget, selectedLayerIds]);

  // Double-click any photo in bottom filmstrip -> clip by width uncropped into selected layer!
  const handleDoubleClickPhoto = useCallback(
    (photoId: string) => {
      const photo = photosById.get(photoId);
      if (!photo) return;

      mutateSheet((prev) => {
        let targetIdx = prev.layers.findIndex(
          (l) => l.id === primarySelectedLayerId && l.type === 'clip_box'
        );
        if (targetIdx === -1) {
          targetIdx = prev.layers.findIndex(
            (l) =>
              l.type === 'clip_box' &&
              !l.clippedPhoto &&
              (l.slotOrientation === 'portrait') === photo.isPortrait
          );
        }
        if (targetIdx === -1) {
          targetIdx = prev.layers.findIndex((l) => l.type === 'clip_box' && !l.clippedPhoto);
        }
        if (targetIdx === -1) {
          const maxW = photo.isPortrait ? 260 : 420;
          const aspect = photo.width / Math.max(1, photo.height);
          const w = photo.isPortrait ? Math.round(360 * aspect) : maxW;
          const h = photo.isPortrait ? 360 : Math.round(maxW / aspect);
          const newLayer: AlbumLayer = {
            id: `img-${Date.now()}`,
            name: photo.name,
            type: 'image',
            x: Math.round((prev.spec.workWidth - w) / 2),
            y: Math.round((prev.spec.workHeight - h) / 2),
            width: w,
            height: h,
            ...DEFAULT_LAYER_STYLE,
            imageSrc: photo.src,
            sourcePhotoId: photo.id,
            naturalWidth: photo.width,
            naturalHeight: photo.height,
            isSmartObject: clipAsSmartObject,
          };
          setSelectedLayerIds([newLayer.id]);
          setSelectedClipTarget('slot');
          return {
            ...prev,
            layers: insertAboveSelected(prev.layers, [newLayer], primarySelectedLayerId),
          };
        }

        const nextLayers = [...prev.layers];
        const target = nextLayers[targetIdx];
        const oldPhotoId = target.clippedPhoto?.photoId;
        if (oldPhotoId && oldPhotoId !== photo.id) {
          setManualUsedIds((s) => {
            if (!s.has(oldPhotoId)) return s;
            const n = new Set(s);
            n.delete(oldPhotoId);
            return n;
          });
        }
        setManualUnusedIds((s) => {
          if (!s.has(photo.id)) return s;
          const n = new Set(s);
          n.delete(photo.id);
          return n;
        });
        nextLayers[targetIdx] = {
          ...target,
          clippedPhoto: {
            photoId: photo.id,
            photoName: photo.name,
            src: photo.src,
            naturalWidth: photo.width,
            naturalHeight: photo.height,
            scale: 1,
            panX: 0,
            panY: 0,
            flipX: false,
            flipY: false,
            isSmartObject: clipAsSmartObject,
            fitMode: 'cover', // Fills width & height cleanly keeping exact aspect ratio & zero pixel loss!
          },
        };
        setSelectedLayerIds([target.id]);
        return { ...prev, layers: nextLayers };
      }, true);
      pushToast(`Clipped ${photo.name} (cover fill, keep ratio)`, 'success');
    },
    [clipAsSmartObject, mutateSheet, photosById, primarySelectedLayerId, pushToast]
  );

  const handleDropPhotoOnSlot = useCallback(
    (slotId: string, photoId: string) => {
      const photo = photosById.get(photoId);
      if (!photo) return;
      mutateSheet((prev) => {
        const oldSlot = prev.layers.find((l) => l.id === slotId && l.type === 'clip_box');
        const oldPhotoId = oldSlot?.clippedPhoto?.photoId;
        if (oldPhotoId && oldPhotoId !== photo.id) {
          setManualUsedIds((s) => {
            if (!s.has(oldPhotoId)) return s;
            const n = new Set(s);
            n.delete(oldPhotoId);
            return n;
          });
        }
        setManualUnusedIds((s) => {
          if (!s.has(photo.id)) return s;
          const n = new Set(s);
          n.delete(photo.id);
          return n;
        });
        return {
          ...prev,
          layers: prev.layers.map((layer) =>
            layer.id === slotId && layer.type === 'clip_box'
              ? {
                  ...layer,
                  clippedPhoto: {
                    photoId: photo.id,
                    photoName: photo.name,
                    src: photo.src,
                    naturalWidth: photo.width,
                    naturalHeight: photo.height,
                    scale: 1,
                    panX: 0,
                    panY: 0,
                    flipX: false,
                    flipY: false,
                    isSmartObject: clipAsSmartObject,
                    fitMode: 'cover',
                  },
                }
              : layer
          ),
        };
      }, true);
      setSelectedLayerIds([slotId]);
      pushToast(`Clipped ${photo.name} into slot`, 'success');
    },
    [clipAsSmartObject, mutateSheet, photosById, pushToast]
  );

  const handleDropPhotoNewLayer = useCallback(
    (photoId: string, x: number, y: number) => {
      const photo = photosById.get(photoId);
      if (!photo) return;
      const w = photo.isPortrait ? 240 : 340;
      const h = Math.round(w * (photo.height / Math.max(1, photo.width)));
      const newLayer: AlbumLayer = {
        id: `img-${Math.random().toString(36).slice(2, 9)}`,
        name: photo.name,
        type: 'image',
        x: Math.round(x - w / 2),
        y: Math.round(y - h / 2),
        width: w,
        height: h,
        ...DEFAULT_LAYER_STYLE,
        imageSrc: photo.src,
        sourcePhotoId: photo.id,
        naturalWidth: photo.width,
        naturalHeight: photo.height,
        isSmartObject: clipAsSmartObject,
      };
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: insertAboveSelected(prev.layers, [newLayer], primarySelectedLayerId),
        }),
        true
      );
      setSelectedLayerIds([newLayer.id]);
      setSelectedClipTarget('slot');
    },
    [clipAsSmartObject, mutateSheet, photosById, primarySelectedLayerId]
  );

  // Drop or paste any image directly from browser or OS (transparent PNG/JPG/WebP, ZERO bg color added!)
  const handleDropExternalImage = useCallback(
    (src: string, name: string, x?: number, y?: number) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const insert = (natW: number, natH: number) => {
        const aspect = natW / Math.max(1, natH);
        const maxSide = 440;
        const w = aspect >= 1 ? maxSide : Math.round(maxSide * aspect);
        const h = aspect >= 1 ? Math.round(maxSide / aspect) : maxSide;
        const cx = x ?? latestSheetRef.current.spec.workWidth / 2;
        const cy = y ?? latestSheetRef.current.spec.workHeight / 2;
        const newLayer: AlbumLayer = {
          id: `ext-img-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: name || 'Dropped Image',
          type: 'image',
          x: Math.round(cx - w / 2),
          y: Math.round(cy - h / 2),
          width: Math.max(40, w),
          height: Math.max(40, h),
          ...DEFAULT_LAYER_STYLE,
          imageSrc: src,
          naturalWidth: natW,
          naturalHeight: natH,
          isSmartObject: clipAsSmartObject,
        };
        mutateSheet(
          (prev) => ({
            ...prev,
            layers: insertAboveSelected(prev.layers, [newLayer], primarySelectedLayerId),
          }),
          true
        );
        setSelectedLayerIds([newLayer.id]);
        setSelectedClipTarget('slot');
        pushToast(`Added "${name}" (original transparency kept)`, 'success');
      };
      img.onload = () => insert(img.naturalWidth || 400, img.naturalHeight || 300);
      img.onerror = () => insert(400, 300);
      img.src = src;
    },
    [clipAsSmartObject, mutateSheet, primarySelectedLayerId, pushToast]
  );

  // Drop a photo onto a painted Brush Layer -> keeps the Brush Layer editable underneath
  // and clips the photo directly ABOVE it sized strictly to the drawn brush bounds!
  const handleDropPhotoOnBrushLayer = useCallback(
    (brushLayerId: string, photoId: string) => {
      const photo = photosById.get(photoId);
      const brushLayer = latestSheetRef.current.layers.find((l) => l.id === brushLayerId);
      if (!photo || !brushLayer || !brushLayer.brushStrokes?.length) return;

      const { workWidth, workHeight } = latestSheetRef.current.spec;
      const bounds = computeBrushLayerBounds(brushLayer.brushStrokes, workWidth, workHeight);

      const clippedImgLayer: AlbumLayer = {
        id: `img-clip-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: photo.name,
        type: 'image',
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        ...DEFAULT_LAYER_STYLE,
        isClippingMask: true,
        isSmartObject: clipAsSmartObject,
        imageSrc: photo.src,
        sourcePhotoId: photo.id,
        naturalWidth: photo.width,
        naturalHeight: photo.height,
      };

      mutateSheet((prev) => {
        const idx = prev.layers.findIndex((l) => l.id === brushLayerId);
        if (idx === -1) return prev;
        const next = [...prev.layers];
        next.splice(idx + 1, 0, clippedImgLayer);
        return { ...prev, layers: next };
      }, true);
      setSelectedLayerIds([clippedImgLayer.id]);
      setSelectedClipTarget('slot');
      pushToast(`Clipped "${photo.name}" above "${brushLayer.name}" (brush layer remains editable).`, 'success');
    },
    [clipAsSmartObject, mutateSheet, photosById, pushToast]
  );

  // Global Ctrl+V paste images directly from browser or OS clipboard!
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleDropExternalImage(
              URL.createObjectURL(file),
              file.name || 'pasted-image.png'
            );
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleDropExternalImage]);

  const handleApplyAsset = useCallback(
    async (asset: StudioAsset, dropX?: number, dropY?: number, targetLayerId?: string | null) => {
      if (asset.category === 'backgrounds') {
        mutateSheet((prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.type === 'background'
              ? {
                  ...l,
                  name: `Background — ${asset.name}`,
                  bgColor: asset.bgColor || '#ffffff',
                  bgGradient: asset.bgGradient,
                  bgImageSrc: asset.isLocal ? asset.src : undefined,
                  bgModified: true,
                }
              : l
          ),
        }), true);
        pushToast(`Background set: ${asset.name}`, 'success');
        return;
      }

      if (asset.category === 'masks') {
        const maskUrl = asset.isLocal ? await normalizeMaskImageToAlpha(asset.src) : undefined;
        const lid = targetLayerId ?? primarySelectedLayerId;
        const target = sheet.layers.find(
          (l) => l.id === lid && (l.type === 'clip_box' || l.type === 'image')
        );
        if (target) {
          mutateSheet((prev) => ({
            ...prev,
            layers: prev.layers.map((l) =>
              l.id === target.id
                ? {
                    ...l,
                    maskShape: maskUrl ? 'none' : asset.maskShape || 'none',
                    maskUrl,
                    shapeModified: false,
                  }
                : l
            ),
          }), true);
          pushToast(`Applied ${asset.name} to ${target.name}`, 'success');
        } else {
          handleAddStandaloneMaskLayer(
            asset.maskShape || 'rounded',
            asset.name,
            maskUrl,
            asset.defaultWidth || 420,
            asset.defaultHeight || 340,
            dropX,
            dropY
          );
        }
        return;
      }

      const isOverlay = asset.category === 'overlays';
      const w = asset.defaultWidth || (isOverlay ? sheet.spec.workWidth : 240);
      const h = asset.defaultHeight || (isOverlay ? sheet.spec.workHeight : 240);
      const newLayer: AlbumLayer = {
        id: `ast-${Math.random().toString(36).slice(2, 9)}`,
        name: asset.name,
        type: 'image',
        x: isOverlay ? 0 : Math.round((dropX ?? sheet.spec.workWidth / 2) - w / 2),
        y: isOverlay ? 0 : Math.round((dropY ?? sheet.spec.workHeight / 2) - h / 2),
        width: w,
        height: h,
        ...DEFAULT_LAYER_STYLE,
        opacity: asset.defaultOpacity ?? 100,
        blendMode: asset.defaultBlendMode ?? 'normal',
        imageSrc: asset.src,
        assetCategory: asset.category,
      };
      mutateSheet(
        (prev) => ({
          ...prev,
          layers: insertAboveSelected(prev.layers, [newLayer], primarySelectedLayerId),
        }),
        true
      );
      setSelectedLayerIds([newLayer.id]);
      setSelectedClipTarget('slot');
    },
    [
      handleAddStandaloneMaskLayer,
      mutateSheet,
      primarySelectedLayerId,
      pushToast,
      sheet.layers,
      sheet.spec.workHeight,
      sheet.spec.workWidth,
    ]
  );

  // Check if exactly 2 image/clip_box layers are selected (enables Swap Two!)
  const swappablePair = useMemo(() => {
    if (selectedLayerIds.length !== 2) return null;
    const a = sheet.layers.find((l) => l.id === selectedLayerIds[0]);
    const b = sheet.layers.find((l) => l.id === selectedLayerIds[1]);
    if (!a || !b) return null;
    const isMedia = (l: AlbumLayer) => l.type === 'clip_box' || l.type === 'image';
    if (isMedia(a) && isMedia(b)) return [a, b] as const;
    return null;
  }, [selectedLayerIds, sheet.layers]);

  // Context menu action handler
  const handleContextMenuAction = useCallback(
    (action: ContextMenuAction) => {
      if (action === 'duplicate') return handleDuplicateSelected();
      if (action === 'delete') return handleDeleteSelected();

      if (action === 'swap_two' && swappablePair) {
        const [a, b] = swappablePair;
        mutateSheet((prev) => {
          const layers = prev.layers.map((l) => {
            if (l.id !== a.id && l.id !== b.id) return l;
            const other = l.id === a.id ? b : a;
            if (l.type === 'clip_box' && other.type === 'clip_box') {
              return { ...l, clippedPhoto: other.clippedPhoto ? { ...other.clippedPhoto } : null };
            }
            if (l.type === 'image' && other.type === 'image') {
              return {
                ...l,
                imageSrc: other.imageSrc,
                sourcePhotoId: other.sourcePhotoId,
                name: other.name,
                naturalWidth: other.naturalWidth,
                naturalHeight: other.naturalHeight,
              };
            }
            // Mixed clip_box <-> image swap
            if (l.type === 'clip_box' && other.type === 'image' && other.imageSrc) {
              return {
                ...l,
                clippedPhoto: {
                  photoId: other.sourcePhotoId || other.id,
                  photoName: other.name,
                  src: other.imageSrc,
                  naturalWidth: other.naturalWidth || other.width,
                  naturalHeight: other.naturalHeight || other.height,
                  scale: 1,
                  panX: 0,
                  panY: 0,
                  flipX: false,
                  flipY: false,
                  isSmartObject: clipAsSmartObject,
                  fitMode: 'cover' as const,
                },
              };
            }
            if (l.type === 'image' && other.type === 'clip_box' && other.clippedPhoto) {
              return {
                ...l,
                imageSrc: other.clippedPhoto.src,
                sourcePhotoId: other.clippedPhoto.photoId,
                name: other.clippedPhoto.photoName,
                naturalWidth: other.clippedPhoto.naturalWidth,
                naturalHeight: other.clippedPhoto.naturalHeight,
              };
            }
            return l;
          });
          return { ...prev, layers };
        }, true);
        pushToast('Swapped photos between selected layers.', 'success');
        return;
      }

      if (action === 'copy_style') {
        const srcLayer = sheet.layers.find((l) => l.id === contextMenu.layerId);
        if (!srcLayer || srcLayer.type === 'background') return;
        setCopiedStyle({
          opacity: srcLayer.opacity,
          blendMode: srcLayer.blendMode,
          cornerRadius: srcLayer.cornerRadius,
          maskShape: srcLayer.maskShape,
          stroke: { ...srcLayer.stroke },
          shadow: { ...srcLayer.shadow },
          colorOverlay: srcLayer.colorOverlay ? { ...srcLayer.colorOverlay } : undefined,
          shapeFillColor: srcLayer.shapeFillColor || srcLayer.boxFillColor,
        });
        pushToast(`Copied style & attributes from "${srcLayer.name}".`, 'success');
        return;
      }

      if (action === 'paste_style') {
        if (!copiedStyle) {
          pushToast('No copied layer style yet.', 'info');
          return;
        }
        const targets =
          selectedLayerIds.length > 0
            ? new Set(selectedLayerIds)
            : contextMenu.layerId
            ? new Set([contextMenu.layerId])
            : new Set<string>();
        if (targets.size === 0) return;
        mutateSheet(
          (prev) => ({
            ...prev,
            layers: prev.layers.map((l) => {
              if (!targets.has(l.id) || l.type === 'background') return l;
              return {
                ...l,
                opacity: copiedStyle.opacity,
                blendMode: copiedStyle.blendMode,
                cornerRadius: copiedStyle.cornerRadius,
                maskShape: copiedStyle.maskShape,
                stroke: { ...copiedStyle.stroke },
                shadow: { ...copiedStyle.shadow },
                colorOverlay: copiedStyle.colorOverlay
                  ? { ...copiedStyle.colorOverlay }
                  : l.colorOverlay,
                ...(copiedStyle.shapeFillColor && (l.isShapeLayer || l.type === 'clip_box')
                  ? {
                      shapeFillColor: copiedStyle.shapeFillColor,
                      boxFillColor: copiedStyle.shapeFillColor,
                    }
                  : {}),
                effectsModified: true,
                shapeModified: true,
              };
            }),
          }),
          true
        );
        pushToast(`Pasted style & attributes to ${targets.size} layer(s).`, 'success');
        return;
      }

      const id = contextMenu.layerId;
      if (!id) return;

      mutateSheet((prev) => {
        const layers = [...prev.layers];
        const idx = layers.findIndex((l) => l.id === id);
        if (idx === -1) return prev;
        const l = layers[idx];

        if (action === 'bring_front' && l.type !== 'background') {
          layers.splice(idx, 1);
          layers.push(l);
        } else if (action === 'send_back' && l.type !== 'background') {
          layers.splice(idx, 1);
          const off = layers.some((x) => x.type === 'background') ? 1 : 0;
          layers.splice(off, 0, l);
        } else if (action === 'flip_h') {
          layers[idx] = { ...l, flipX: !l.flipX };
        } else if (action === 'flip_v') {
          layers[idx] = { ...l, flipY: !l.flipY };
        } else if (action === 'fit_width' && l.clippedPhoto) {
          layers[idx] = {
            ...l,
            clippedPhoto: {
              ...l.clippedPhoto,
              fitMode: 'contain',
              scale: 1,
              panX: 0,
              panY: 0,
              lockedRect: undefined,
            },
          };
        } else if (action === 'fit_cover' && l.clippedPhoto) {
          layers[idx] = {
            ...l,
            clippedPhoto: {
              ...l.clippedPhoto,
              fitMode: 'cover',
              scale: 1,
              panX: 0,
              panY: 0,
              lockedRect: undefined,
            },
          };
        } else if (action === 'release_clip' && l.type === 'clip_box' && l.clippedPhoto) {
          const cp = l.clippedPhoto;
          const standaloneId = `img-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const natW = Math.max(1, cp.naturalWidth || l.width);
          const natH = Math.max(1, cp.naturalHeight || l.height);
          const ratio = natW / natH;
          const w = Math.max(60, Math.round(l.width));
          const h = Math.max(60, Math.round(w / ratio));
          const releasedLayer: AlbumLayer = {
            id: standaloneId,
            name: cp.photoName,
            type: 'image',
            x: Math.round(l.x + (l.width - w) / 2),
            y: Math.round(l.y + (l.height - h) / 2),
            width: w,
            height: h,
            ...DEFAULT_LAYER_STYLE,
            flipX: cp.flipX,
            flipY: cp.flipY,
            imageSrc: cp.src,
            sourcePhotoId: cp.photoId,
            naturalWidth: cp.naturalWidth,
            naturalHeight: cp.naturalHeight,
            isSmartObject: cp.isSmartObject,
            isClippingMask: false,
            ...(l.psdGroupPath ? { psdGroupPath: [...l.psdGroupPath] } : {}),
          };
          layers[idx] = { ...l, clippedPhoto: null };
          layers.splice(idx + 1, 0, releasedLayer);
          setSelectedLayerIds([standaloneId]);
          setSelectedClipTarget('slot');
          pushToast(`Released "${cp.photoName}" directly above "${l.name}".`, 'success');
        } else if (action === 'toggle_smart' && l.clippedPhoto) {
          layers[idx] = {
            ...l,
            clippedPhoto: {
              ...l.clippedPhoto,
              isSmartObject: !l.clippedPhoto.isSmartObject,
            },
          };
        } else if (action === 'toggle_clip_mask' && l.type !== 'background') {
          layers[idx] = { ...l, isClippingMask: !l.isClippingMask };
        } else if (action === 'toggle_lock' && l.type !== 'background') {
          layers[idx] = { ...l, locked: !l.locked };
        } else if (action === 'rename_clip_h' && l.type !== 'background') {
          layers[idx] = {
            ...l,
            name: 'RAPID_CLIP_BOX',
            type: 'clip_box',
            slotOrientation: 'landscape',
            isShapeLayer: true,
            originalShapeSrc: l.originalShapeSrc || l.imageSrc,
            clippedPhoto: l.clippedPhoto ?? null,
          };
        } else if (action === 'rename_clip_v' && l.type !== 'background') {
          layers[idx] = {
            ...l,
            name: 'RAPID_CLIP_BOX_V',
            type: 'clip_box',
            slotOrientation: 'portrait',
            isShapeLayer: true,
            originalShapeSrc: l.originalShapeSrc || l.imageSrc,
            clippedPhoto: l.clippedPhoto ?? null,
          };
        } else if (action === 'clear_box' && l.type === 'clip_box') {
          layers[idx] = { ...l, clippedPhoto: null };
        }
        return { ...prev, layers };
      }, true);
    },
    [
      clipAsSmartObject,
      contextMenu.layerId,
      copiedStyle,
      handleDeleteSelected,
      handleDuplicateSelected,
      mutateSheet,
      pushToast,
      selectedLayerIds,
      sheet.layers,
      swappablePair,
    ]
  );

  // Open context menu directly from Layers panel (supports Swap Two Selected!)
  const handleOpenLayerContextMenu = useCallback(
    (x: number, y: number, layerId: string) => {
      if (!selectedLayerIds.includes(layerId)) {
        setSelectedLayerIds([layerId]);
      }
      setContextMenu({ visible: true, x, y, layerId, stackedLayerIds: [layerId] });
    },
    [selectedLayerIds]
  );

  // Open PSD template NON-DESTRUCTIVELY into its own Photoshop-style document tab!
  const handleSelectTemplate = useCallback(
    async (template: PsdTemplateItem) => {
      try {
        const { layers: rawLayers, guides: psdGuides } = await loadPsdTemplateToLayers(
          template,
          sheet.spec.workWidth,
          sheet.spec.workHeight
        );
        // Preserve exact user selection order (1, 2, 3...) when clipping photos!
        const selected = Array.from(selectedPhotoIds)
          .map((id) => photosById.get(id))
          .filter(Boolean) as PhotoItem[];
        const { updatedLayers, usedPhotoIds: placed } =
          selected.length > 0
            ? assignPhotosToLayers(rawLayers, selected, false, clipAsSmartObject)
            : { updatedLayers: rawLayers, usedPhotoIds: [] };

        const docTitle = template.name.replace(/\.psd$/i, '');
        const newDoc: AlbumSheet = {
          id: `sheet-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          title: docTitle,
          templateId: template.id,
          spec: sheet.spec,
          layers: updatedLayers,
          guides: psdGuides,
        };

        const existingMatch = docs.find((d) => d.templateId === template.id);
        setDocs((prev) => {
          if (prev.length === 1 && isUntouchedBlankSheet(prev[0])) return [newDoc];
          const existingIdx = prev.findIndex((d) => d.templateId === template.id);
          if (existingIdx !== -1 && placed.length === 0) {
            return prev;
          }
          if (existingIdx !== -1) {
            const copy = [...prev];
            copy[existingIdx] = { ...newDoc, id: prev[existingIdx].id };
            return copy;
          }
          return [...prev, newDoc];
        });
        setActiveDocId(existingMatch ? existingMatch.id : newDoc.id);
        setHistoryPast([]);
        setHistoryFuture([]);
        historySnapshotRef.current = null;
        if (psdGuides.length > 0) setShowGuides(true);
        setSelectedLayerIds([]);
        setSelectedClipTarget('slot');
        setCropEditLayerId(null);
        setZoomMode('fit');
        pushToast(
          placed.length > 0
            ? `Opened "${docTitle}" · ${placed.length} matching photos clipped`
            : `Opened "${docTitle}" untouched (${psdGuides.length} guides)`,
          'success'
        );
      } catch (err) {
        pushToast(
          `Failed to open PSD: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    },
    [clipAsSmartObject, docs, photosById, pushToast, selectedPhotoIds, sheet.spec]
  );

  // Drag & drop external PSD files straight from OS Explorer/Finder!
  const handleDropExternalPsd = useCallback(
    async (files: File[], autoOpenFirst = true) => {
      setIsIndexingPsd(true);
      setIndexProgress({ done: 0, total: files.length });
      const loaded: PsdTemplateItem[] = [];
      for (let i = 0; i < files.length; i++) {
        try {
          const tpl = await indexLocalPsdFile(files[i]);
          loaded.push(tpl);
          setIndexProgress({ done: i + 1, total: files.length });
        } catch (err) {
          console.warn('PSD drop skipped:', files[i].name, err);
        }
      }
      setIsIndexingPsd(false);
      setIndexProgress(null);

      if (loaded.length > 0) {
        setTemplates((prev) => dedupeByName([...loaded, ...prev]));
        pushToast(`Indexed ${loaded.length} PSD template(s).`, 'success');
        if (autoOpenFirst) {
          await handleSelectTemplate(loaded[0]);
        }
      }
    },
    [handleSelectTemplate, pushToast]
  );

  // Drag & drop external Layout PSD files
  const handleDropLayoutFiles = useCallback(
    async (files: File[]) => {
      setIsIndexingLayouts(true);
      const loaded: PsdTemplateItem[] = [];
      for (const f of files) {
        try {
          const tpl = await indexLocalPsdFile(f);
          loaded.push(tpl);
        } catch (err) {
          console.warn('Layout PSD skipped:', f.name, err);
        }
      }
      setIsIndexingLayouts(false);
      if (loaded.length > 0) {
        setLayouts((prev) => dedupeByName([...loaded, ...prev]));
        pushToast(`Added ${loaded.length} layout PSD(s).`, 'success');
      }
    },
    [pushToast]
  );

  // Photoshop-style "Convert to Layers" — inserts half-sheet layout onto Left / Right / Center!
  const handleInsertLayout = useCallback(
    async (layout: PsdTemplateItem) => {
      try {
        const converted = await loadLayoutPsdAsLayers(
          layout,
          sheet.spec.workWidth,
          sheet.spec.workHeight,
          layoutPlacement
        );
        if (converted.length === 0) {
          pushToast('Layout PSD had no visible layers to insert.', 'warning');
          return;
        }
        mutateSheet(
          (prev) => ({
            ...prev,
            layers: insertAboveSelected(prev.layers, converted, primarySelectedLayerId),
          }),
          true
        );
        setSelectedLayerIds(converted.map((l) => l.id));
        setSelectedClipTarget('slot');
        pushToast(
          `Inserted "${layout.name.replace(/\.psd$/i, '')}" (${converted.length} layers) on ${layoutPlacement.toUpperCase()}`,
          'success'
        );
      } catch (err) {
        pushToast(
          `Failed to insert layout: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      }
    },
    [
      layoutPlacement,
      mutateSheet,
      primarySelectedLayerId,
      pushToast,
      sheet.spec.workHeight,
      sheet.spec.workWidth,
    ]
  );

  const loadServerPhotosDir = useCallback(
    async (dirPath: string, isInitial = false) => {
      try {
        const res = await apiScanImages(dirPath);
        setServerPhotosDir(res.dir);
        setPhotoDirHandle(null);
        setPhotoFolderName(res.name);
        setPhotos((prev) => {
          if (isInitial) return res.photos;
          const existingMap = new Map(prev.map((p) => [`${p.name}::${p.lastModified}`, p]));
          if (
            prev.length === res.photos.length &&
            res.photos.every((p) => existingMap.has(`${p.name}::${p.lastModified}`))
          ) {
            return prev;
          }
          // Preserve cached fast thumbnails across polls!
          return res.photos.map((p) => existingMap.get(`${p.name}::${p.lastModified}`) || p);
        });
        if (isInitial) {
          setSelectedPhotoIds(new Set());
          setManualUsedIds(new Set());
          setManualUnusedIds(new Set());
          pushToast(`Loaded ${res.photos.length} photos from "${res.name}"`, 'success');
        }
      } catch (err) {
        if (isInitial) {
          pushToast(err instanceof Error ? err.message : 'Could not open photos folder', 'error');
        }
      }
    },
    [pushToast]
  );

  const loadServerPsdsDir = useCallback(
    async (dirPath: string) => {
      setIsIndexingPsd(true);
      try {
        const res = await apiScanPsds(dirPath);
        const deduped = dedupeByName(res.templates);
        setPsdFolderName(res.name);
        setTemplates(deduped);
        pushToast(`Indexed ${deduped.length} PSD thumbnails from "${res.name}"`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not scan PSD folder', 'error');
      } finally {
        setIsIndexingPsd(false);
      }
    },
    [pushToast]
  );

  const loadServerLayoutsDir = useCallback(
    async (dirPath: string) => {
      setIsIndexingLayouts(true);
      try {
        const res = await apiScanPsds(dirPath);
        const deduped = dedupeByName(res.templates);
        setLayoutsFolderName(res.name);
        setLayouts(deduped);
        pushToast(`Indexed ${deduped.length} layout PSD(s) from "${res.name}"`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not scan layouts folder', 'error');
      } finally {
        setIsIndexingLayouts(false);
      }
    },
    [pushToast]
  );

  // Auto-load saved Settings default folders immediately on app startup!
  useEffect(() => {
    if (autoLoadedDefaultsRef.current) return;
    autoLoadedDefaultsRef.current = true;
    const dp = studioSettings.defaultPaths;
    if (dp.psdTemplates?.trim()) {
      loadServerPsdsDir(dp.psdTemplates.trim()).catch(() => {});
    }
    if (dp.layouts?.trim()) {
      loadServerLayoutsDir(dp.layouts.trim()).catch(() => {});
    }
    const assetDirs: Array<[AssetCategory, string | undefined]> = [
      ['masks', dp.masks],
      ['backgrounds', dp.backgrounds],
      ['stickers', dp.stickers],
      ['overlays', dp.overlays],
    ];
    assetDirs.forEach(([category, dirPath]) => {
      const clean = dirPath?.trim();
      if (!clean) return;
      fetch('/api/fs/scan-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dir: clean }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(async (data) => {
          if (!data?.items?.length) return;
          const isMasks = category === 'masks';
          const added: StudioAsset[] = await Promise.all(
            (data.items as Array<{ name: string; url: string }>).map(async (item) => ({
              id: `srv-auto-${category}-${item.name}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              name: item.name.replace(/\.[^.]+$/, ''),
              category,
              src: isMasks ? await normalizeMaskImageToAlpha(item.url) : item.url,
              isLocal: true,
              defaultBlendMode: category === 'overlays' ? 'screen' : 'normal',
              defaultOpacity: category === 'overlays' ? 60 : 100,
            }))
          );
          setAssets((prev) => [...added, ...prev]);
        })
        .catch(() => {});
    });
  }, [loadServerLayoutsDir, loadServerPsdsDir, studioSettings.defaultPaths]);

  const handleOpenPhotosFolder = useCallback(async () => {
    try {
      const picked = await apiPickFolder('Select Wedding Photos Folder');
      if (picked.native) {
        if (picked.path) await loadServerPhotosDir(picked.path, true);
        return;
      }
    } catch {
      // Fallback to built-in folder modal
    }
    setFolderModal({ open: true, mode: 'photos', title: 'Select Photos Folder' });
  }, [loadServerPhotosDir]);

  const handleOpenPsdFolder = useCallback(async () => {
    try {
      const picked = await apiPickFolder('Select PSD Templates Folder');
      if (picked.native) {
        if (picked.path) await loadServerPsdsDir(picked.path);
        return;
      }
    } catch {
      // Fallback to built-in folder modal
    }
    setFolderModal({ open: true, mode: 'psds', title: 'Select PSD Templates Folder' });
  }, [loadServerPsdsDir]);

  const handleOpenLayoutsFolder = useCallback(async () => {
    try {
      const picked = await apiPickFolder('Select Layouts Folder (.PSD)');
      if (picked.native) {
        if (picked.path) await loadServerLayoutsDir(picked.path);
        return;
      }
    } catch {
      // Fallback to built-in folder modal
    }
    setFolderModal({ open: true, mode: 'layouts', title: 'Select Layouts Folder (.PSD)' });
  }, [loadServerLayoutsDir]);

  // Lightweight 4-second real-time folder polling (preserves cached thumbnails, zero lag!)
  useEffect(() => {
    if (!serverPhotosDir) return;
    let inFlight = false;
    const id = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        await loadServerPhotosDir(serverPhotosDir, false);
      } finally {
        inFlight = false;
      }
    }, 4000);
    return () => clearInterval(id);
  }, [serverPhotosDir, loadServerPhotosDir]);

  useEffect(() => {
    if (!photoDirHandle) return;
    const id = setInterval(async () => {
      const existingMap = new Map<string, PhotoItem>();
      for (const p of photosRef.current) {
        existingMap.set(`${p.name}::${p.size}::${p.lastModified}`, p);
      }
      const { photos: scanned, addedCount, removedCount } = await readPhotosFromDirectory(
        photoDirHandle,
        existingMap
      );
      if (addedCount > 0 || removedCount > 0) setPhotos(scanned);
    }, 2000);
    return () => clearInterval(id);
  }, [photoDirHandle]);

  const handleFallbackUploadPhotos = useCallback(
    async (files: FileList) => {
      const loaded = await readPhotosFromFileList(files);
      if (loaded.length === 0) return;
      setPhotos((prev) => [...prev, ...loaded]);
      pushToast(`Added ${loaded.length} images (fast thumbnails generating).`, 'success');
    },
    [pushToast]
  );

  const handleMoveUsedToFolder = useCallback(async () => {
    const used = photos.filter((p) => usedPhotoIds.has(p.id));
    if (used.length === 0) return;
    setIsMoving(true);
    try {
      if (serverPhotosDir) {
        const res = await apiMoveFiles(
          serverPhotosDir,
          'used',
          used.map((p) => p.name)
        );
        const movedNames = new Set(res.moved);
        setPhotos((prev) => prev.filter((p) => !movedNames.has(p.name)));
        pushToast(`Moved ${res.moved.length} photos to "used/" folder.`, 'success');
      } else if (photoDirHandle) {
        const res = await moveFilesToSubfolder(photoDirHandle, 'used', used);
        const movedIds = new Set(res.movedIds);
        setPhotos((prev) => prev.filter((p) => !movedIds.has(p.id)));
        pushToast(`Moved ${res.movedIds.length} photos to "used/" folder.`, 'success');
      } else {
        const usedSet = new Set(used.map((p) => p.id));
        setPhotos((prev) => prev.filter((p) => !usedSet.has(p.id)));
        pushToast(`Removed ${used.length} used photos from active strip.`, 'success');
      }
    } finally {
      setIsMoving(false);
    }
  }, [photoDirHandle, photos, pushToast, serverPhotosDir, usedPhotoIds]);

  const handleMoveSelectedToNotUsed = useCallback(async () => {
    const chosen = photos.filter((p) => selectedPhotoIds.has(p.id));
    if (chosen.length === 0) return;
    setIsMoving(true);
    try {
      if (serverPhotosDir) {
        const res = await apiMoveFiles(
          serverPhotosDir,
          'not used',
          chosen.map((p) => p.name)
        );
        const movedNames = new Set(res.moved);
        setPhotos((prev) => prev.filter((p) => !movedNames.has(p.name)));
        setSelectedPhotoIds(new Set());
        pushToast(`Moved ${res.moved.length} photos to "not used/" folder.`, 'success');
      } else if (photoDirHandle) {
        const res = await moveFilesToSubfolder(photoDirHandle, 'not used', chosen);
        const movedIds = new Set(res.movedIds);
        setPhotos((prev) => prev.filter((p) => !movedIds.has(p.id)));
        setSelectedPhotoIds(new Set());
        pushToast(`Moved ${res.movedIds.length} photos to "not used/" folder.`, 'success');
      } else {
        const chosenSet = new Set(chosen.map((p) => p.id));
        setPhotos((prev) => prev.filter((p) => !chosenSet.has(p.id)));
        setSelectedPhotoIds(new Set());
        pushToast(`Moved ${chosen.length} selected photos out of queue.`, 'success');
      }
    } finally {
      setIsMoving(false);
    }
  }, [photoDirHandle, photos, pushToast, selectedPhotoIds, serverPhotosDir]);

  const handleSelectPhoto = useCallback(
    (id: string, mode: 'single' | 'toggle' | 'range') => {
      setSelectedPhotoIds((prev) => {
        const next = new Set(prev);
        if (mode === 'single') {
          next.clear();
          next.add(id);
        } else if (mode === 'toggle') {
          if (next.has(id)) next.delete(id);
          else next.add(id);
        } else if (mode === 'range' && lastClickedPhotoIdRef.current) {
          const idxA = photos.findIndex((p) => p.id === lastClickedPhotoIdRef.current);
          const idxB = photos.findIndex((p) => p.id === id);
          if (idxA !== -1 && idxB !== -1) {
            const [s, e] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
            for (let i = s; i <= e; i++) next.add(photos[i].id);
          }
        }
        lastClickedPhotoIdRef.current = id;
        return next;
      });
    },
    [photos]
  );

  const handleShuffleRefit = useCallback(() => {
    const selected = Array.from(selectedPhotoIds)
      .map((id) => photosById.get(id))
      .filter(Boolean) as PhotoItem[];
    const pool = selected.length > 0 ? selected : photos;
    if (pool.length === 0) {
      pushToast('Load photos first to shuffle and re-fit.', 'warning');
      return;
    }
    mutateSheet((prev) => {
      const { updatedLayers } = assignPhotosToLayers(prev.layers, pool, true, clipAsSmartObject);
      return { ...prev, layers: updatedLayers };
    }, true);
    pushToast('Shuffled photos across placeholders.', 'success');
  }, [clipAsSmartObject, mutateSheet, photos, photosById, pushToast, selectedPhotoIds]);

  const handleChangeSpec = useCallback(
    (nextSpec: SheetSpec) => {
      mutateSheet((prev) => {
        const sx = nextSpec.workWidth / prev.spec.workWidth;
        const sy = nextSpec.workHeight / prev.spec.workHeight;
        return {
          ...prev,
          spec: nextSpec,
          guides: prev.guides.map((g) => ({
            ...g,
            position: Math.round(g.orientation === 'v' ? g.position * sx : g.position * sy),
          })),
          layers: prev.layers.map((l) =>
            l.type === 'background'
              ? { ...l, width: nextSpec.workWidth, height: nextSpec.workHeight }
              : {
                  ...l,
                  x: Math.round(l.x * sx),
                  y: Math.round(l.y * sy),
                  width: Math.round(l.width * sx),
                  height: Math.round(l.height * sy),
                }
          ),
        };
      }, true);
      pushToast(
        `Sheet updated to ${nextSpec.widthInches}×${nextSpec.heightInches} in @ ${nextSpec.dpi} DPI`,
        'success'
      );
    },
    [mutateSheet, pushToast]
  );

  const handleExportPsd = useCallback(() => {
    setExportModalOpen(true);
  }, []);

  const handleConfirmExportPsd = useCallback(
    async (dir: string, cleanBase: string) => {
      const trimmedDir = dir.trim();
      const safeBase = cleanBase.replace(/(\.psd)+$/i, '').trim() || 'spread';
      if (trimmedDir) {
        setExportDir(trimmedDir);
        try {
          localStorage.setItem('rapidalbum_export_dir', trimmedDir);
        } catch {
          // ignore
        }
      }

      setIsExporting('psd');
      try {
        const buffer = await buildSheetPsdBuffer(sheet);
        if (trimmedDir) {
          const resp = await fetch('/api/fs/save-psd', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-export-dir': trimmedDir,
              'x-export-name': safeBase,
            },
            body: buffer,
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            throw new Error(data.error || 'Could not save PSD to folder');
          }
          setExportModalOpen(false);
          pushToast(`Saved "${data.filename || `${safeBase}.psd`}" to ${trimmedDir}`, 'success');
        } else {
          const blob = new Blob([buffer], { type: 'application/octet-stream' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${safeBase}.psd`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          setExportModalOpen(false);
          pushToast(`Downloaded "${safeBase}.psd"`, 'success');
        }
      } catch (err) {
        pushToast(
          `PSD export failed: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      } finally {
        setIsExporting(null);
      }
    },
    [pushToast, sheet]
  );

  const handleExportJpg = useCallback(async () => {
    setIsExporting('jpg');
    try {
      await exportSheetToJpg(sheet);
      pushToast(
        `Exported ${sheet.spec.widthInches}×${sheet.spec.heightInches} in @ ${sheet.spec.dpi} DPI .JPG`,
        'success'
      );
    } catch (err) {
      pushToast(
        `JPG export failed: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setIsExporting(null);
    }
  }, [pushToast, sheet]);

  // ALL Photoshop Keyboard Shortcuts!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const key = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && e.altKey && key === 'i') {
        e.preventDefault();
        setSheetModalMode('resize');
        setSheetSizeOpen(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'n') {
        e.preventDefault();
        setSheetModalMode('new');
        setSheetSizeOpen(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'h') {
        e.preventDefault();
        setShowGuides((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && key === 'r') {
        e.preventDefault();
        setShowRulers((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.altKey && key === 'g') {
        e.preventDefault();
        if (selectedLayerIds.length > 0) {
          const selSet = new Set(selectedLayerIds);
          mutateSheet(
            (prev) => ({
              ...prev,
              layers: prev.layers.map((l) =>
                selSet.has(l.id) && l.type !== 'background'
                  ? { ...l, isClippingMask: !l.isClippingMask }
                  : l
              ),
            }),
            true
          );
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && key === 't') {
        e.preventDefault();
        setTool('transform');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && key === 'u') {
        e.preventDefault();
        const targetId = selectedLayerIds[selectedLayerIds.length - 1] || null;
        const target = latestSheetRef.current.layers.find((l) => l.id === targetId);
        if (target && target.type !== 'background') {
          setHueSatModal({
            open: true,
            layerId: target.id,
            orig: target.hueSat
              ? { ...target.hueSat }
              : { hue: 0, saturation: 0, lightness: 0, colorize: false },
          });
        }
        return;
      }

      if (e.shiftKey && e.key === 'F5') {
        e.preventDefault();
        setBrushPopup({ open: true, x: window.innerWidth / 2 - 120, y: 120 });
        return;
      }

      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setZoomMode('fit');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '1') {
        e.preventDefault();
        setZoomMode('custom');
        setZoomPercent(100);
        return;
      }

      if (isInput) return;

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === '[') {
          e.preventDefault();
          setBrushSettings((prev) => {
            const step = prev.size <= 20 ? 2 : prev.size <= 60 ? 5 : prev.size <= 200 ? 15 : prev.size <= 600 ? 35 : 80;
            return { ...prev, size: Math.max(1, prev.size - step) };
          });
          return;
        }
        if (e.key === ']') {
          e.preventDefault();
          setBrushSettings((prev) => {
            const step = prev.size < 20 ? 2 : prev.size < 60 ? 5 : prev.size < 200 ? 15 : prev.size < 600 ? 35 : 80;
            return { ...prev, size: Math.min(800, prev.size + step) };
          });
          return;
        }
        if (key === 'x') {
          e.preventDefault();
          setBrushSettings((prev) => {
            const isBlack = prev.color.toLowerCase() === '#000000' || prev.color.toLowerCase() === '#000';
            return { ...prev, color: isBlack ? '#ffffff' : '#000000' };
          });
          return;
        }
        if (key === 'v') {
          setTool('move');
          return;
        }
        if (key === 'b') {
          setTool('brush');
          return;
        }
        if (key === 'e') {
          setTool('eraser');
          return;
        }
        if (key === 't') {
          setTool('text');
          return;
        }
        if (key === 'z') {
          setTool('zoom');
          return;
        }
      }

      if (e.key === 'Escape') {
        setCropEditLayerId(null);
        setBrushPopup((p) => ({ ...p, open: false }));
        setContextMenu((p) => ({ ...p, visible: false }));
        if (tool === 'transform') setTool('move');
        return;
      }

      if (selectedLayerIds.length === 0) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      let ndx = 0;
      let ndy = 0;
      if (e.key === 'ArrowLeft') ndx = -step;
      else if (e.key === 'ArrowRight') ndx = step;
      else if (e.key === 'ArrowUp') ndy = -step;
      else if (e.key === 'ArrowDown') ndy = step;

      if (ndx !== 0 || ndy !== 0) {
        e.preventDefault();
        const selSet = new Set(selectedLayerIds);
        const moves = latestSheetRef.current.layers
          .filter((l) => selSet.has(l.id) && !l.locked && l.type !== 'background')
          .map((l) => ({ id: l.id, x: l.x + ndx, y: l.y + ndy }));
        if (moves.length > 0) handleMoveLayersBatch(moves, true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDeleteSelected, handleMoveLayersBatch, handleRedo, handleUndo, mutateSheet, selectedLayerIds, tool]);

  const contextLayer = sheet.layers.find((l) => l.id === contextMenu.layerId) || null;
  const stackedLayers = contextMenu.stackedLayerIds
    .map((id) => sheet.layers.find((l) => l.id === id))
    .filter(Boolean) as AlbumLayer[];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0D0D0F] text-[#E4E4E7]">
      {/* Photoshop-style 2-row Top Menu & Tool Options Bar */}
      <TopToolbar
        spec={sheet.spec}
        tool={tool}
        brushSettings={brushSettings}
        selectedLayer={selectedLayer}
        canUndo={historyPast.length > 0}
        canRedo={historyFuture.length > 0}
        zoomMode={zoomMode}
        zoomPercent={zoomPercent}
        showGuides={showGuides}
        showRulers={showRulers}
        isExporting={isExporting}
        onSelectTool={setTool}
        onChangeBrush={(patch) => setBrushSettings((prev) => ({ ...prev, ...patch }))}
        onOpenBrushPopup={() =>
          setBrushPopup({ open: true, x: window.innerWidth / 2 - 120, y: 120 })
        }
        onUpdateLayer={handleUpdateLayer}
        onAlignLayer={handleAlignLayer}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenPhotosFolder={handleOpenPhotosFolder}
        onOpenPsdFolder={handleOpenPsdFolder}
        onCreateNewPsd={() => {
          setSheetModalMode('new');
          setSheetSizeOpen(true);
        }}
        onAddClipBox={handleAddClipBox}
        onAddDecorBox={handleAddDecorBox}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenSheetSize={() => {
          setSheetModalMode('resize');
          setSheetSizeOpen(true);
        }}
        onOpenHueSat={() => {
          const target = selectedLayerIds.length
            ? sheet.layers.find((l) => l.id === selectedLayerIds[selectedLayerIds.length - 1])
            : null;
          if (!target || target.type === 'background') {
            pushToast('Select a layer first to adjust Hue/Saturation.', 'info');
            return;
          }
          setHueSatModal({
            open: true,
            layerId: target.id,
            orig: target.hueSat
              ? { ...target.hueSat }
              : { hue: 0, saturation: 0, lightness: 0, colorize: false },
          });
        }}
        onToggleGuides={() => setShowGuides((v) => !v)}
        onToggleRulers={() => setShowRulers((v) => !v)}
        onAddGuide={(orientation) => {
          const pos =
            orientation === 'v'
              ? Math.round(sheet.spec.workWidth / 2)
              : Math.round(sheet.spec.workHeight / 2);
          mutateSheet(
            (prev) => ({
              ...prev,
              guides: [
                ...prev.guides,
                { id: `g-${Date.now()}`, orientation, position: pos },
              ],
            }),
            false
          );
          setShowGuides(true);
        }}
        onClearGuides={() => mutateSheet((prev) => ({ ...prev, guides: [] }), false)}
        onZoomFit={() => setZoomMode('fit')}
        onZoom100={() => {
          setZoomMode('custom');
          setZoomPercent(100);
        }}
        onZoomStep={(delta) => {
          setZoomMode('custom');
          setZoomPercent((prev) => Math.max(15, Math.min(400, prev + delta)));
        }}
        onShuffleRefit={handleShuffleRefit}
        onAddText={handleAddTextLayer}
        onExportPsd={handleExportPsd}
        onExportJpg={handleExportJpg}
      />

      {/* Main Split: Left Column (Canvas + Bottom Dock) | FULL-HEIGHT Right Sidebar */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Column: Tool Rail + Canvas on top, Bottom Dock flush underneath (NOT full-width!) */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <LeftToolRail
              tool={tool}
              showGuides={showGuides}
              showRulers={showRulers}
              onSelectTool={setTool}
              onToggleGuides={() => setShowGuides((v) => !v)}
              onToggleRulers={() => setShowRulers((v) => !v)}
              onOpenSheetSize={() => {
                setSheetModalMode('resize');
                setSheetSizeOpen(true);
              }}
              onAddDecorBox={handleAddDecorBox}
            />

            <div className="relative flex-1 min-w-0 min-h-0 flex flex-col">
              <CanvasEditor
                sheet={sheet}
                openDocs={docs.map((d) => ({
                  id: d.id,
                  title: d.title,
                  isEmpty: isUntouchedBlankSheet(d),
                }))}
                activeDocId={sheet.id}
                hasPsdContent={
                  Boolean(sheet.templateId) || sheet.layers.some((l) => l.type !== 'background')
                }
                tool={tool}
                brushSettings={brushSettings}
                zoomMode={zoomMode}
                zoomPercent={zoomPercent}
                selectedLayerIds={selectedLayerIds}
                selectedClipTarget={selectedClipTarget}
                cropEditLayerId={cropEditLayerId}
                showGuides={showGuides}
                showRulers={showRulers}
                onSwitchDoc={handleSwitchDoc}
                onCloseDoc={handleCloseDoc}
                onSelectLayer={handleSelectLayerCanvas}
                onEnterCropEdit={setCropEditLayerId}
                onUpdateLayer={handleUpdateLayer}
                onMoveLayersBatch={handleMoveLayersBatch}
                onCommitHistory={commitHistoryNow}
                onAddBrushStroke={handleAddBrushStroke}
                onAddMaskBrushStroke={handleAddMaskBrushStroke}
                onOpenBrushPopup={(x, y) => setBrushPopup({ open: true, x, y })}
                onAddGuide={(orientation, position) =>
                  mutateSheet(
                    (prev) => ({
                      ...prev,
                      guides: [
                        ...prev.guides,
                        { id: `g-${Date.now()}`, orientation, position },
                      ],
                    }),
                    false
                  )
                }
                onUpdateGuide={(id, position) =>
                  mutateSheet(
                    (prev) => ({
                      ...prev,
                      guides: prev.guides.map((g) => (g.id === id ? { ...g, position } : g)),
                    }),
                    false
                  )
                }
                onRemoveGuide={(id) =>
                  mutateSheet(
                    (prev) => ({ ...prev, guides: prev.guides.filter((g) => g.id !== id) }),
                    false
                  )
                }
                onOpenContextMenu={(x, y, layerId, stackedIds) =>
                  setContextMenu({ visible: true, x, y, layerId, stackedLayerIds: stackedIds })
                }
                onDropPhotoOnSlot={handleDropPhotoOnSlot}
                onDropPhotoOnBrushLayer={handleDropPhotoOnBrushLayer}
                onDropPhotoNewLayer={handleDropPhotoNewLayer}
                onDropExternalImage={handleDropExternalImage}
                onDropAssetOnCanvas={(asset, x, y, targetId) =>
                  void handleApplyAsset(asset, x, y, targetId)
                }
                onDropExternalPsd={(files) => void handleDropExternalPsd(files, true)}
                onOpenPsdFolder={handleOpenPsdFolder}
                onOpenPhotosFolder={handleOpenPhotosFolder}
                onZoomStep={(delta) => {
                  setZoomMode('custom');
                  setZoomPercent((prev) => Math.max(15, Math.min(400, prev + delta)));
                }}
                onZoomAt={(nextPercent) => {
                  setZoomMode('custom');
                  setZoomPercent(nextPercent);
                }}
                photosById={photosById}
                assetsById={assetsById}
              />

              {/* Subtle Toasts */}
              {toasts.length > 0 && (
                <div className="pointer-events-none absolute bottom-4 left-4 flex flex-col gap-2 z-40">
                  {toasts.map((t) => (
                    <div
                      key={t.id}
                      className={`px-3 py-1.5 rounded text-xs font-medium shadow-xl border backdrop-blur-sm ${
                        t.tone === 'success'
                          ? 'bg-[#171f1a]/95 border-emerald-500/40 text-emerald-200'
                          : t.tone === 'warning'
                          ? 'bg-[#221d14]/95 border-amber-500/40 text-amber-200'
                          : t.tone === 'error'
                          ? 'bg-[#241618]/95 border-rose-500/40 text-rose-200'
                          : 'bg-[#1c1c21]/95 border-white/15 text-zinc-200'
                      }`}
                    >
                      {t.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom Filmstrip & Assets Dock (sits flush next to full-height Right Sidebar!) */}
          <BottomDock
            photos={photos}
            selectedPhotoIds={selectedPhotoIds}
            usedPhotoIds={usedPhotoIds}
            photoFolderName={photoFolderName}
            isPolling={Boolean(serverPhotosDir || photoDirHandle)}
            isMoving={isMoving}
            clipAsSmartObject={clipAsSmartObject}
            assets={assets}
            onToggleSmartObject={setClipAsSmartObject}
            onOpenPhotosFolder={handleOpenPhotosFolder}
            onFallbackUploadPhotos={handleFallbackUploadPhotos}
            onSelectPhoto={handleSelectPhoto}
            onDoubleClickPhoto={handleDoubleClickPhoto}
            onMarkPhotosUsed={handleMarkPhotosUsed}
            onSelectAllUnused={() =>
              setSelectedPhotoIds(
                new Set(photos.filter((p) => !usedPhotoIds.has(p.id)).map((p) => p.id))
              )
            }
            onClearSelection={() => setSelectedPhotoIds(new Set())}
            onMoveUsedToFolder={handleMoveUsedToFolder}
            onMoveSelectedToNotUsed={handleMoveSelectedToNotUsed}
            onOpenAssetsFolder={(category) =>
              setFolderModal({
                open: true,
                mode: 'assets',
                title: `Select Local ${category} Folder`,
                assetCategory: category,
              })
            }
            onApplyAsset={(asset) => void handleApplyAsset(asset)}
          />
        </div>

        {/* FULL-HEIGHT Right Split Panel: PSD Templates + Layers + Photoshop Footer */}
        <aside className="w-[320px] shrink-0 h-full flex flex-col border-l border-white/10 bg-[#18181B] min-h-0">
          <TemplatePanel
            templates={templates}
            layouts={layouts}
            layoutPlacement={layoutPlacement}
            activeTemplateId={sheet.templateId}
            selectedPortraitCount={selectedCounts.portrait}
            selectedLandscapeCount={selectedCounts.landscape}
            isIndexingPsd={isIndexingPsd}
            isIndexingLayouts={isIndexingLayouts}
            indexProgress={indexProgress}
            psdFolderName={psdFolderName || undefined}
            layoutsFolderName={layoutsFolderName || undefined}
            onChangeLayoutPlacement={setLayoutPlacement}
            onLoadPsdFolder={handleOpenPsdFolder}
            onLoadLayoutsFolder={handleOpenLayoutsFolder}
            onCreateNewPsd={() => {
              setSheetModalMode('new');
              setSheetSizeOpen(true);
            }}
            onDropPsdFiles={(files) => void handleDropExternalPsd(files, false)}
            onDropLayoutFiles={(files) => void handleDropLayoutFiles(files)}
            onSelectTemplate={handleSelectTemplate}
            onInsertLayout={(layout) => void handleInsertLayout(layout)}
          />

          <LayersPanel
            layers={sheet.layers}
            selectedLayerIds={selectedLayerIds}
            selectedClipTarget={selectedClipTarget}
            onSelectLayer={handleSelectLayerPanel}
            onSelectClipPhoto={handleSelectClipPhoto}
            onSelectMaskTarget={handleSelectMaskTarget}
            onOpenLayerContextMenu={handleOpenLayerContextMenu}
            onUpdateSelectedLayers={handleUpdateSelectedLayers}
            onUpdateSingleLayer={handleUpdateLayer}
            onUpdateStroke={handleUpdateStroke}
            onUpdateShadow={handleUpdateShadow}
            onUpdateColorOverlay={handleUpdateColorOverlay}
            onCommitHistory={commitHistoryNow}
            onReorderLayer={handleReorderLayer}
            onAddLayerMaskWithBrush={handleAddLayerMaskWithBrush}
            onNewEmptyLayer={handleNewEmptyLayer}
            onAddTextLayer={handleAddTextLayer}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
          />
        </aside>
      </div>

      {/* Right-click Layer Stack Context Menu */}
      <ContextMenu
        visible={contextMenu.visible}
        x={contextMenu.x}
        y={contextMenu.y}
        layer={contextLayer}
        selectedCount={selectedLayerIds.length}
        canSwapTwo={Boolean(swappablePair)}
        hasCopiedStyle={Boolean(copiedStyle)}
        stackedLayers={stackedLayers}
        selectedClipTarget={selectedClipTarget}
        onClose={() => setContextMenu((prev) => ({ ...prev, visible: false }))}
        onSelectStackedLayer={(id) => {
          setSelectedLayerIds([id]);
          setSelectedClipTarget('slot');
          setCropEditLayerId(null);
          setContextMenu((prev) => ({ ...prev, layerId: id }));
        }}
        onSelectStackedTarget={(id, target) => {
          setSelectedLayerIds([id]);
          setSelectedClipTarget(target);
          setCropEditLayerId(null);
          setContextMenu((prev) => ({ ...prev, layerId: id }));
        }}
        onUpdateCornerRadius={(radius, commit) =>
          handleUpdateSelectedLayers({ cornerRadius: radius }, commit)
        }
        onAction={handleContextMenuAction}
      />

      {/* Brush Settings HUD (Right-click in Brush tool or Shift+F5) */}
      <BrushSettingsPopup
        open={brushPopup.open}
        x={brushPopup.x}
        y={brushPopup.y}
        settings={brushSettings}
        customBrushes={customBrushes}
        onAddCustomBrushes={handleAddCustomBrushes}
        onDeleteCustomBrush={handleDeleteCustomBrush}
        onChange={(patch) => setBrushSettings((prev) => ({ ...prev, ...patch }))}
        onClose={() => setBrushPopup((prev) => ({ ...prev, open: false }))}
      />

      {/* Studio Settings (Theme & Default Paths) */}
      <SettingsModal
        open={settingsOpen}
        settings={studioSettings}
        onSave={handleSaveStudioSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Ctrl+Alt+I Sheet Size & DPI / Ctrl+N New Empty PSD Dialog */}
      <SheetSizeModal
        open={sheetSizeOpen}
        mode={sheetModalMode}
        spec={sheet.spec}
        onClose={() => setSheetSizeOpen(false)}
        onApply={handleChangeSpec}
        onCreateNew={handleCreateNewEmptyPsd}
      />

      {/* Export Layered .PSD Modal (remembers folder path, enforces single .psd extension) */}
      <ExportPsdModal
        open={exportModalOpen}
        defaultName={sheet.title}
        initialDir={exportDir}
        specLabel={`${sheet.spec.widthInches}×${sheet.spec.heightInches} in @ ${sheet.spec.dpi} DPI (${Math.round(sheet.spec.widthInches * sheet.spec.dpi)}×${Math.round(sheet.spec.heightInches * sheet.spec.dpi)} px)`}
        isExporting={isExporting === 'psd'}
        onClose={() => setExportModalOpen(false)}
        onBrowseFolder={() =>
          setFolderModal({
            open: true,
            mode: 'export',
            title: 'Select Export Folder for .PSD',
          })
        }
        onConfirmExport={(dir, cleanBase) => void handleConfirmExportPsd(dir, cleanBase)}
      />

      {/* Photoshop-style Hue/Saturation popup (Ctrl+U) */}
      <HueSaturationModal
        open={hueSatModal.open}
        layerName={
          sheet.layers.find((l) => l.id === hueSatModal.layerId)?.name || 'Layer'
        }
        initial={hueSatModal.orig}
        onLiveChange={(val) => {
          if (!hueSatModal.layerId) return;
          const lid = hueSatModal.layerId;
          mutateSheet(
            (prev) => ({
              ...prev,
              layers: prev.layers.map((l) =>
                l.id === lid ? { ...l, hueSat: val || undefined } : l
              ),
            }),
            false
          );
        }}
        onConfirm={(val) => {
          if (hueSatModal.layerId) {
            const lid = hueSatModal.layerId;
            const isNeutral =
              !val.hue && !val.saturation && !val.lightness && !val.colorize;
            mutateSheet(
              (prev) => ({
                ...prev,
                layers: prev.layers.map((l) =>
                  l.id === lid
                    ? { ...l, hueSat: isNeutral ? undefined : { ...val } }
                    : l
                ),
              }),
              true
            );
          }
          setHueSatModal((p) => ({ ...p, open: false, layerId: null }));
        }}
        onCancel={() => {
          if (hueSatModal.layerId) {
            const lid = hueSatModal.layerId;
            const o = hueSatModal.orig;
            const isNeutral =
              !o.hue && !o.saturation && !o.lightness && !o.colorize;
            mutateSheet(
              (prev) => ({
                ...prev,
                layers: prev.layers.map((l) =>
                  l.id === lid
                    ? { ...l, hueSat: isNeutral ? undefined : { ...o } }
                    : l
                ),
              }),
              false
            );
          }
          setHueSatModal((p) => ({ ...p, open: false, layerId: null }));
        }}
      />

      {/* Server-backed Local Folder Browser Modal */}
      <FolderBrowserModal
        open={folderModal.open}
        title={folderModal.title}
        mode={folderModal.mode === 'layouts' ? 'psds' : folderModal.mode}
        onClose={() => setFolderModal((prev) => ({ ...prev, open: false }))}
        onSelectPath={async (dirPath) => {
          if (folderModal.mode === 'export') {
            setExportDir(dirPath);
            try {
              localStorage.setItem('rapidalbum_export_dir', dirPath);
            } catch {
              // ignore
            }
            pushToast(`Export folder set: ${dirPath}`, 'success');
          } else if (folderModal.mode === 'photos') {
            await loadServerPhotosDir(dirPath, true);
          } else if (folderModal.mode === 'psds') {
            await loadServerPsdsDir(dirPath);
          } else if (folderModal.mode === 'layouts') {
            await loadServerLayoutsDir(dirPath);
          } else if (folderModal.mode === 'assets' && folderModal.assetCategory) {
            try {
              const res = await fetch('/api/fs/scan-assets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dir: dirPath }),
              });
              const data = await res.json();
              const isMasks = folderModal.assetCategory === 'masks';
              const rawItems: Array<{ name: string; url: string }> = data.items || [];
              const added: StudioAsset[] = await Promise.all(
                rawItems.map(async (item) => ({
                  id: `srv-asset-${item.name}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  name: item.name.replace(/\.[^.]+$/, ''),
                  category: folderModal.assetCategory!,
                  src: isMasks ? await normalizeMaskImageToAlpha(item.url) : item.url,
                  isLocal: true,
                  defaultBlendMode:
                    folderModal.assetCategory === 'overlays' ? 'screen' : 'normal',
                  defaultOpacity: folderModal.assetCategory === 'overlays' ? 60 : 100,
                }))
              );
              setAssets((prev) => [...added, ...prev]);
              pushToast(`Loaded ${added.length} local assets.`, 'success');
            } catch {
              pushToast('Could not load local assets folder.', 'error');
            }
          }
        }}
      />
    </div>
  );
}
