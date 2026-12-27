import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brush,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  Eye,
  EyeOff,
  FilePlus2,
  Folder,
  FolderOpen,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Lock,
  ScanEye,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import { AlbumLayer, BlendMode, LayerColorOverlay, MaskShape, StrokePosition } from '../types/album';

interface LayersPanelProps {
  layers: AlbumLayer[]; // bottom-to-top order
  selectedLayerIds: string[];
  selectedClipTarget: 'slot' | 'photo';
  onSelectLayer: (id: string, mode: 'single' | 'toggle' | 'range') => void;
  onSelectClipPhoto: (slotId: string) => void;
  onSelectMaskTarget?: (layerId: string, target: 'slot' | 'photo') => void;
  onOpenLayerContextMenu: (x: number, y: number, layerId: string) => void;
  onUpdateSelectedLayers: (patch: Partial<AlbumLayer>, commitHistory?: boolean) => void;
  onUpdateSingleLayer: (id: string, patch: Partial<AlbumLayer>, commitHistory?: boolean) => void;
  onUpdateStroke: (
    patch: Partial<AlbumLayer['stroke']>,
    commitHistory?: boolean
  ) => void;
  onUpdateShadow: (
    patch: Partial<AlbumLayer['shadow']>,
    commitHistory?: boolean
  ) => void;
  onUpdateColorOverlay: (
    patch: Partial<LayerColorOverlay>,
    commitHistory?: boolean
  ) => void;
  onCommitHistory: () => void;
  onReorderLayer: (sourceId: string, targetId: string) => void;
  onAddLayerMaskWithBrush: (inverted: boolean) => void;
  onNewEmptyLayer: () => void;
  onAddTextLayer: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
}

const BLEND_MODES: Array<{ value: BlendMode; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'hard-light', label: 'Hard Light' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'color-dodge', label: 'Color Dodge' },
  { value: 'color-burn', label: 'Color Burn' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'hue', label: 'Hue' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'color', label: 'Color' },
  { value: 'luminosity', label: 'Luminosity' },
];

const MASK_OPTIONS: Array<{ value: MaskShape; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'rounded', label: 'Rounded' },
  { value: 'arch', label: 'Arch' },
  { value: 'oval', label: 'Oval' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'soft_edges', label: 'Soft Fade' },
];

type PanelRow =
  | {
      kind: 'group';
      groupKey: string;
      name: string;
      depth: number;
      layerIds: string[];
      allVisible: boolean;
    }
  | {
      kind: 'layer';
      layer: AlbumLayer;
      depth: number;
    };

const LayersPanelInner: React.FC<LayersPanelProps> = ({
  layers,
  selectedLayerIds,
  selectedClipTarget,
  onSelectLayer,
  onSelectClipPhoto,
  onSelectMaskTarget,
  onOpenLayerContextMenu,
  onUpdateSelectedLayers,
  onUpdateSingleLayer,
  onUpdateStroke,
  onUpdateShadow,
  onUpdateColorOverlay,
  onCommitHistory,
  onReorderLayer,
  onAddLayerMaskWithBrush,
  onNewEmptyLayer,
  onAddTextLayer,
  onDuplicateSelected,
  onDeleteSelected,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragLayerId, setDragLayerId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [activeTab, setActiveTab] = useState<'layers' | 'attributes'>('layers');

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const selectedSet = new Set(selectedLayerIds);
  const primaryId = selectedLayerIds[selectedLayerIds.length - 1] || null;
  const primaryLayer = layers.find((l) => l.id === primaryId) || null;
  const multiCount = selectedLayerIds.length;
  const isShapeSelected = Boolean(
    primaryLayer && (primaryLayer.isShapeLayer || primaryLayer.type === 'clip_box')
  );
  const canShowAttributes = Boolean(primaryLayer && primaryLayer.type !== 'background');

  // If user deselects or selects background, return automatically to Layers tab
  useEffect(() => {
    if (!canShowAttributes && activeTab === 'attributes') {
      setActiveTab('layers');
    }
  }, [canShowAttributes, activeTab]);

  // AUTO-EXPAND collapsed group + AUTO-SCROLL selected layer into view (just like Photoshop!)
  useEffect(() => {
    if (!primaryId || activeTab !== 'layers') return;
    const layer = layers.find((l) => l.id === primaryId);
    if (!layer) return;

    if (layer.psdGroupPath && layer.psdGroupPath.length > 0) {
      setCollapsedGroups((prev) => {
        let changed = false;
        const next = new Set(prev);
        let prefix = '';
        for (const seg of layer.psdGroupPath!) {
          prefix = prefix ? `${prefix}/${seg}` : seg;
          if (next.has(prefix)) {
            next.delete(prefix);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    const timer = requestAnimationFrame(() => {
      const el = rowRefs.current.get(primaryId);
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    });
    return () => cancelAnimationFrame(timer);
  }, [primaryId, layers, activeTab]);

  const canSwapHint = useMemo(() => {
    if (selectedLayerIds.length !== 2) return false;
    const a = layers.find((l) => l.id === selectedLayerIds[0]);
    const b = layers.find((l) => l.id === selectedLayerIds[1]);
    if (!a || !b) return false;
    const isMedia = (l: AlbumLayer) => l.type === 'clip_box' || l.type === 'image';
    return isMedia(a) && isMedia(b);
  }, [layers, selectedLayerIds]);

  const panelRows = useMemo<PanelRow[]>(() => {
    const reversed = [...layers].reverse();
    const hasAnyGroups = reversed.some((l) => l.psdGroupPath && l.psdGroupPath.length > 0);
    if (!hasAnyGroups) {
      return reversed.map((layer) => ({ kind: 'layer', layer, depth: 0 }));
    }

    const groupLayerIds = new Map<string, string[]>();
    const groupAllVisible = new Map<string, boolean>();
    for (const l of reversed) {
      const path = l.psdGroupPath || [];
      let prefix = '';
      for (let i = 0; i < path.length; i++) {
        prefix = prefix ? `${prefix}/${path[i]}` : path[i];
        const ids = groupLayerIds.get(prefix) || [];
        ids.push(l.id);
        groupLayerIds.set(prefix, ids);
        const prevVis = groupAllVisible.get(prefix);
        groupAllVisible.set(prefix, prevVis === undefined ? l.visible : prevVis || l.visible);
      }
    }

    const emittedGroups = new Set<string>();
    const rows: PanelRow[] = [];

    for (const l of reversed) {
      const path = l.psdGroupPath || [];
      let prefix = '';
      let hiddenByCollapsedAncestor = false;

      for (let i = 0; i < path.length; i++) {
        const seg = path[i];
        prefix = prefix ? `${prefix}/${seg}` : seg;
        if (hiddenByCollapsedAncestor) break;
        if (!emittedGroups.has(prefix)) {
          emittedGroups.add(prefix);
          rows.push({
            kind: 'group',
            groupKey: prefix,
            name: seg,
            depth: i,
            layerIds: groupLayerIds.get(prefix) || [],
            allVisible: groupAllVisible.get(prefix) ?? true,
          });
        }
        if (collapsedGroups.has(prefix)) {
          hiddenByCollapsedAncestor = true;
        }
      }

      if (!hiddenByCollapsedAncestor) {
        rows.push({ kind: 'layer', layer: l, depth: path.length });
      }
    }
    return rows;
  }, [layers, collapsedGroups]);

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const toggleGroupVisibility = (layerIds: string[], makeVisible: boolean) => {
    for (const id of layerIds) {
      onUpdateSingleLayer(id, { visible: makeVisible }, false);
    }
    onCommitHistory();
  };

  const startRename = (layer: AlbumLayer) => {
    setRenamingId(layer.id);
    setRenameDraft(layer.name);
  };

  const commitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) onUpdateSingleLayer(id, { name: trimmed }, true);
    setRenamingId(null);
  };

  const getLayerThumb = (layer: AlbumLayer) => {
    if (layer.type === 'background') {
      return (
        <div
          className="w-7 h-5 rounded-[2px] border border-white/20 shrink-0"
          style={{
            backgroundColor: layer.bgColor || '#ffffff',
            backgroundImage: layer.bgImageSrc
              ? `url(${layer.bgImageSrc})`
              : layer.bgGradient,
            backgroundSize: 'cover',
          }}
        />
      );
    }
    if (layer.type === 'brush') {
      return (
        <div className="w-7 h-5 rounded-[2px] flex items-center justify-center bg-white/8 border border-white/15 text-zinc-200 shrink-0">
          <Brush className="w-3 h-3" />
        </div>
      );
    }
    if (layer.type === 'clip_box') {
      if (layer.originalShapeSrc) {
        return (
          <div
            className={`w-7 h-5 rounded-[2px] overflow-hidden border alpha-checker shrink-0 flex items-center justify-center ${
              layer.slotOrientation === 'portrait' ? 'border-yellow-400/80' : 'border-white/25'
            }`}
          >
            <img
              src={layer.originalShapeSrc}
              alt={layer.name}
              decoding="async"
              loading="lazy"
              className="w-full h-full object-contain"
            />
          </div>
        );
      }
      return (
        <div
          className={`w-7 h-5 rounded-[2px] flex items-center justify-center shrink-0 border border-dashed ${
            layer.slotOrientation === 'portrait'
              ? 'border-yellow-400/80 text-yellow-400'
              : 'border-zinc-400/70 text-zinc-400'
          }`}
          style={{ backgroundColor: layer.shapeFillColor || layer.boxFillColor || '#23232a' }}
        >
          <Square className="w-3 h-3" />
        </div>
      );
    }
    if (layer.type === 'text') {
      return (
        <div className="w-7 h-5 rounded-[2px] flex items-center justify-center bg-white/8 border border-white/15 text-zinc-200 shrink-0">
          <Type className="w-3 h-3" />
        </div>
      );
    }
    return (
      <div
        className="w-7 h-5 rounded-[2px] overflow-hidden border border-white/20 alpha-checker shrink-0 flex items-center justify-center"
        style={{
          backgroundColor:
            !layer.imageSrc && layer.isShapeLayer ? layer.shapeFillColor || '#3b3b44' : undefined,
        }}
      >
        {layer.imageSrc ? (
          <img
            src={layer.imageSrc}
            alt={layer.name}
            referrerPolicy="no-referrer"
            decoding="async"
            loading="lazy"
            className="w-full h-full object-contain"
          />
        ) : layer.isShapeLayer ? (
          <Square className="w-3 h-3 text-white/70" />
        ) : (
          <ImageIcon className="w-3 h-3 text-zinc-400" />
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#18181B]">
      {/* Header Tabs: Layers | Dynamic Attributes (appears when Shape / Clip Box selected!) */}
      <div className="h-8 shrink-0 flex items-center justify-between px-1.5 border-b border-white/8 bg-[#141417]">
        <div className="flex items-center h-full gap-0.5">
          <button
            onClick={() => setActiveTab('layers')}
            className={`h-full px-2.5 flex items-center gap-1.5 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'layers'
                ? 'border-[#E5A93C] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#E5A93C]" />
            <span>Layers</span>
            <span className="text-[10px] font-mono-tabular text-zinc-500">{layers.length}</span>
          </button>

          {canShowAttributes && (
            <button
              onClick={() => setActiveTab('attributes')}
              className={`h-full px-2.5 flex items-center gap-1.5 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'attributes'
                  ? 'border-[#E5A93C] text-white'
                  : 'border-transparent text-sky-300 hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
              <span>Attributes</span>
            </button>
          )}
        </div>

        {canSwapHint ? (
          <span className="text-[9px] font-mono-tabular text-[#E5A93C] bg-[#E5A93C]/12 border border-[#E5A93C]/25 px-1.5 py-0.5 rounded-sm whitespace-nowrap">
            Right-click Swap
          </span>
        ) : multiCount > 1 ? (
          <span className="text-[10px] font-mono-tabular text-[#E5A93C] px-1">
            {multiCount} sel
          </span>
        ) : null}
      </div>

      {activeTab === 'attributes' && primaryLayer && canShowAttributes ? (
        /* Dynamic Layer Attributes Inspector (works for ALL non-background layers!) */
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
          <div className="text-[10px] font-mono-tabular text-zinc-400 border-b border-white/8 pb-1.5 flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-zinc-200">{primaryLayer.name}</span>
            <span className="text-sky-400 shrink-0 capitalize">
              {isShapeSelected ? 'Shape / Box' : primaryLayer.type}
            </span>
          </div>

          {/* Geometry + Rotation */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['X', 'x', primaryLayer.x],
                ['Y', 'y', primaryLayer.y],
                ['Width', 'width', primaryLayer.width],
                ['Height', 'height', primaryLayer.height],
                ['Rotate °', 'rotation', primaryLayer.rotation || 0],
              ] as const
            ).map(([label, key, val]) => (
              <label key={key} className="flex items-center justify-between gap-2 bg-[#121215] px-2 py-1 rounded border border-white/8">
                <span className="text-[10px] text-zinc-400">{label}</span>
                <input
                  type="number"
                  value={Math.round(val)}
                  onChange={(e) =>
                    onUpdateSingleLayer(
                      primaryLayer.id,
                      {
                        [key]:
                          key === 'width' || key === 'height'
                            ? Math.max(12, Number(e.target.value) || 12)
                            : Number(e.target.value) || 0,
                      },
                      true
                    )
                  }
                  className="w-16 bg-transparent text-right font-mono-tabular text-white outline-none"
                />
              </label>
            ))}
            <label className="flex items-center justify-between gap-2 bg-[#121215] px-2 py-1 rounded border border-white/8">
              <span className="text-[10px] text-zinc-400">Op %</span>
              <input
                type="number"
                min={0}
                max={100}
                value={Math.round(primaryLayer.opacity)}
                onChange={(e) =>
                  onUpdateSingleLayer(
                    primaryLayer.id,
                    { opacity: Math.max(0, Math.min(100, Number(e.target.value) || 0)) },
                    true
                  )
                }
                className="w-14 bg-transparent text-right font-mono-tabular text-white outline-none"
              />
            </label>
          </div>

          {/* Blend Mode */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-zinc-400">Blend Mode</span>
            <select
              value={primaryLayer.blendMode}
              onChange={(e) =>
                onUpdateSingleLayer(primaryLayer.id, { blendMode: e.target.value as BlendMode }, true)
              }
              className="bg-[#222227] text-zinc-200 text-[10px] px-2 py-1 rounded border border-white/10 outline-none"
            >
              {BLEND_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Fill & Radius */}
          <div className="space-y-2 pt-2 border-t border-white/8">
            {isShapeSelected && (
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-400">Fill Color</span>
                <input
                  type="color"
                  value={primaryLayer.shapeFillColor || primaryLayer.boxFillColor || '#25252b'}
                  onChange={(e) =>
                    onUpdateSingleLayer(
                      primaryLayer.id,
                      { shapeFillColor: e.target.value, boxFillColor: e.target.value },
                      true
                    )
                  }
                  className="w-6 h-5 rounded border border-white/25 bg-transparent cursor-pointer"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <span className="text-[10px] text-zinc-400 w-16">Radius</span>
              <input
                type="range"
                min={0}
                max={220}
                value={primaryLayer.cornerRadius || 0}
                onChange={(e) =>
                  onUpdateSelectedLayers({ cornerRadius: Number(e.target.value) }, false)
                }
                onMouseUp={onCommitHistory}
                className="studio-slider flex-1"
              />
              <span className="text-[10px] font-mono-tabular text-[#E5A93C] w-9 text-right">
                {primaryLayer.cornerRadius || 0}px
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-zinc-400">Mask Shape</span>
              <select
                value={primaryLayer.maskShape}
                onChange={(e) =>
                  onUpdateSelectedLayers(
                    { maskShape: e.target.value as MaskShape, maskUrl: undefined },
                    true
                  )
                }
                className="bg-[#222227] text-zinc-200 text-[10px] px-2 py-1 rounded border border-white/10 outline-none"
              >
                {MASK_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Border / Stroke with Inside | Outside | Center Radio Buttons */}
          <div className="space-y-2 pt-2 border-t border-white/8">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={primaryLayer.stroke.enabled}
                  onChange={(e) => onUpdateStroke({ enabled: e.target.checked }, true)}
                  className="accent-[#E5A93C] w-3 h-3"
                />
                Border / Stroke
              </span>
              <input
                type="color"
                value={primaryLayer.stroke.color}
                onChange={(e) => onUpdateStroke({ color: e.target.value, enabled: true }, true)}
                className="w-5 h-4 rounded border border-white/25 bg-transparent cursor-pointer"
              />
            </label>

            <div className="flex items-center gap-2">
              <span className="text-[10px] text-zinc-400 w-10">Size</span>
              <input
                type="range"
                min={1}
                max={48}
                value={primaryLayer.stroke.width}
                onChange={(e) => onUpdateStroke({ width: Number(e.target.value), enabled: true }, false)}
                onMouseUp={onCommitHistory}
                className="studio-slider flex-1"
              />
              <span className="text-[10px] font-mono-tabular text-zinc-200 w-8 text-right">
                {primaryLayer.stroke.width}px
              </span>
            </div>

            <div className="flex items-center gap-3 text-[10px] text-zinc-300">
              {(['inside', 'outside', 'center'] as StrokePosition[]).map((pos) => (
                <label key={pos} className="flex items-center gap-1 cursor-pointer capitalize">
                  <input
                    type="radio"
                    name="attrStrokePos"
                    value={pos}
                    checked={(primaryLayer.stroke.position || 'inside') === pos}
                    onChange={() => onUpdateStroke({ position: pos, enabled: true }, true)}
                    className="accent-[#E5A93C] w-3 h-3"
                  />
                  {pos}
                </label>
              ))}
            </div>
          </div>

          {/* Color Overlay */}
          <div className="space-y-2 pt-2 border-t border-white/8">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={Boolean(primaryLayer.colorOverlay?.enabled)}
                  onChange={(e) => onUpdateColorOverlay({ enabled: e.target.checked }, true)}
                  className="accent-[#E5A93C] w-3 h-3"
                />
                Color Overlay
              </span>
              <input
                type="color"
                value={primaryLayer.colorOverlay?.color || '#e5a93c'}
                onChange={(e) => onUpdateColorOverlay({ color: e.target.value, enabled: true }, true)}
                className="w-5 h-4 rounded border border-white/25 bg-transparent cursor-pointer"
              />
            </label>
            {primaryLayer.colorOverlay?.enabled && (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400 w-10">Op</span>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    value={primaryLayer.colorOverlay.opacity}
                    onChange={(e) => onUpdateColorOverlay({ opacity: Number(e.target.value) }, false)}
                    onMouseUp={onCommitHistory}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[10px] font-mono-tabular text-zinc-200 w-8 text-right">
                    {primaryLayer.colorOverlay.opacity}%
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-zinc-400">Blend</span>
                  <select
                    value={primaryLayer.colorOverlay.blendMode}
                    onChange={(e) =>
                      onUpdateColorOverlay({ blendMode: e.target.value as BlendMode }, true)
                    }
                    className="bg-[#222227] text-zinc-200 text-[10px] px-1.5 py-0.5 rounded border border-white/10 outline-none"
                  >
                    {BLEND_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Drop Shadow */}
          <div className="space-y-2 pt-2 border-t border-white/8">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={primaryLayer.shadow.enabled}
                  onChange={(e) => onUpdateShadow({ enabled: e.target.checked }, true)}
                  className="accent-[#E5A93C] w-3 h-3"
                />
                Drop Shadow
              </span>
              <input
                type="color"
                value={primaryLayer.shadow.color}
                onChange={(e) => onUpdateShadow({ color: e.target.value, enabled: true }, true)}
                className="w-5 h-4 rounded border border-white/25 bg-transparent cursor-pointer"
              />
            </label>
            {primaryLayer.shadow.enabled && (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400 w-10">Blur</span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={primaryLayer.shadow.blur}
                    onChange={(e) => onUpdateShadow({ blur: Number(e.target.value) }, false)}
                    onMouseUp={onCommitHistory}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[10px] font-mono-tabular text-zinc-200 w-8 text-right">
                    {primaryLayer.shadow.blur}px
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between gap-1 bg-[#121215] px-1.5 py-0.5 rounded border border-white/8">
                    <span className="text-[9.5px] text-zinc-400">Off X</span>
                    <input
                      type="number"
                      value={Math.round(primaryLayer.shadow.offsetX)}
                      onChange={(e) =>
                        onUpdateShadow({ offsetX: Number(e.target.value) || 0 }, true)
                      }
                      className="w-10 bg-transparent text-right font-mono-tabular text-[10px] text-white outline-none"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-1 bg-[#121215] px-1.5 py-0.5 rounded border border-white/8">
                    <span className="text-[9.5px] text-zinc-400">Off Y</span>
                    <input
                      type="number"
                      value={Math.round(primaryLayer.shadow.offsetY)}
                      onChange={(e) =>
                        onUpdateShadow({ offsetY: Number(e.target.value) || 0 }, true)
                      }
                      className="w-10 bg-transparent text-right font-mono-tabular text-[10px] text-white outline-none"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-zinc-400 w-10">Op</span>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={primaryLayer.shadow.opacity}
                    onChange={(e) => onUpdateShadow({ opacity: Number(e.target.value) }, false)}
                    onMouseUp={onCommitHistory}
                    className="studio-slider flex-1"
                  />
                  <span className="text-[10px] font-mono-tabular text-zinc-200 w-8 text-right">
                    {primaryLayer.shadow.opacity}%
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Layers Stack View */
        <>
          {/* Blend Mode, Opacity, Corner Radius & Batch Layer FX */}
          <div className="px-2.5 py-2 bg-[#141416] border-b border-white/8 space-y-2 shrink-0 overflow-hidden">
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={primaryLayer?.blendMode || 'normal'}
                disabled={!primaryLayer}
                onChange={(e) =>
                  onUpdateSelectedLayers({ blendMode: e.target.value as BlendMode }, true)
                }
                className="flex-1 min-w-0 bg-[#222227] text-zinc-200 text-[10.5px] px-1.5 py-1 rounded border border-white/10 outline-none focus:border-[#E5A93C] disabled:opacity-40"
              >
                {BLEND_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 w-[104px] shrink-0">
                <span className="text-[10px] text-zinc-400 shrink-0">Op</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  disabled={!primaryLayer}
                  value={primaryLayer?.opacity ?? 100}
                  onChange={(e) =>
                    onUpdateSelectedLayers({ opacity: Number(e.target.value) }, false)
                  }
                  onMouseUp={onCommitHistory}
                  className="studio-slider flex-1 min-w-0 disabled:opacity-40"
                />
                <span className="text-[9.5px] font-mono-tabular text-zinc-200 w-7 text-right shrink-0">
                  {primaryLayer?.opacity ?? 100}%
                </span>
              </div>
            </div>

            {primaryLayer && primaryLayer.type !== 'background' && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-zinc-400 whitespace-nowrap">Radius</span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={primaryLayer.cornerRadius || 0}
                  onChange={(e) =>
                    onUpdateSelectedLayers({ cornerRadius: Number(e.target.value) }, false)
                  }
                  onMouseUp={onCommitHistory}
                  className="studio-slider flex-1"
                />
                <span className="text-[10px] font-mono-tabular text-[#E5A93C] w-9 text-right">
                  {primaryLayer.cornerRadius || 0}px
                </span>
              </div>
            )}

            {primaryLayer && primaryLayer.type !== 'background' && (
              <div className="space-y-1.5 pt-1 border-t border-white/6">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={primaryLayer.isClippingMask}
                      onChange={(e) =>
                        onUpdateSelectedLayers({ isClippingMask: e.target.checked }, true)
                      }
                      className="accent-[#E5A93C] w-3 h-3"
                    />
                    Clip
                  </label>

                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={primaryLayer.stroke.enabled}
                      onChange={(e) => onUpdateStroke({ enabled: e.target.checked }, true)}
                      className="accent-[#E5A93C] w-3 h-3"
                    />
                    Border
                  </label>

                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={primaryLayer.shadow.enabled}
                      onChange={(e) => onUpdateShadow({ enabled: e.target.checked }, true)}
                      className="accent-[#E5A93C] w-3 h-3"
                    />
                    Shadow
                  </label>

                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(primaryLayer.colorOverlay?.enabled)}
                      onChange={(e) =>
                        onUpdateColorOverlay({ enabled: e.target.checked }, true)
                      }
                      className="accent-[#E5A93C] w-3 h-3"
                    />
                    Overlay
                  </label>
                </div>

                {primaryLayer.stroke.enabled && (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-zinc-400">Border</span>
                      <input
                        type="color"
                        value={primaryLayer.stroke.color}
                        onChange={(e) => onUpdateStroke({ color: e.target.value }, true)}
                        className="w-4 h-4 rounded border border-white/25 bg-transparent cursor-pointer"
                      />
                      <input
                        type="range"
                        min={1}
                        max={36}
                        value={primaryLayer.stroke.width}
                        onChange={(e) => onUpdateStroke({ width: Number(e.target.value) }, false)}
                        onMouseUp={onCommitHistory}
                        className="studio-slider flex-1"
                      />
                      <span className="text-[10px] font-mono-tabular text-zinc-200 w-7 text-right">
                        {primaryLayer.stroke.width}px
                      </span>
                    </div>
                    <div className="flex items-center gap-3 pl-1 text-[9.5px] text-zinc-300">
                      {(['inside', 'outside'] as StrokePosition[]).map((pos) => (
                        <label key={pos} className="flex items-center gap-1 cursor-pointer capitalize">
                          <input
                            type="radio"
                            name="strokePosQuick"
                            value={pos}
                            checked={(primaryLayer.stroke.position || 'inside') === pos}
                            onChange={() => onUpdateStroke({ position: pos }, true)}
                            className="accent-[#E5A93C] w-2.5 h-2.5"
                          />
                          {pos}
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {primaryLayer.shadow.enabled && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-zinc-400">Shadow</span>
                    <input
                      type="range"
                      min={2}
                      max={60}
                      value={primaryLayer.shadow.blur}
                      onChange={(e) => onUpdateShadow({ blur: Number(e.target.value) }, false)}
                      onMouseUp={onCommitHistory}
                      className="studio-slider flex-1"
                    />
                    <span className="text-[10px] font-mono-tabular text-zinc-200 w-7 text-right">
                      {primaryLayer.shadow.blur}px
                    </span>
                  </div>
                )}

                {primaryLayer.colorOverlay?.enabled && (
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-zinc-400">Overlay</span>
                    <input
                      type="color"
                      value={primaryLayer.colorOverlay.color}
                      onChange={(e) => onUpdateColorOverlay({ color: e.target.value }, true)}
                      className="w-4 h-4 rounded border border-white/25 bg-transparent cursor-pointer"
                    />
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={primaryLayer.colorOverlay.opacity}
                      onChange={(e) =>
                        onUpdateColorOverlay({ opacity: Number(e.target.value) }, false)
                      }
                      onMouseUp={onCommitHistory}
                      className="studio-slider flex-1"
                    />
                    <span className="text-[10px] font-mono-tabular text-zinc-200 w-7 text-right">
                      {primaryLayer.colorOverlay.opacity}%
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scrollable Layer Stack */}
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
            {panelRows.map((row) => {
              if (row.kind === 'group') {
                const isCollapsed = collapsedGroups.has(row.groupKey);
                return (
                  <div
                    key={`grp-${row.groupKey}`}
                    className="flex items-center gap-1.5 pr-2 py-1 text-[11px] bg-[#1d1d22] hover:bg-[#23232a] text-zinc-200 cursor-pointer select-none"
                    style={{ paddingLeft: 8 + row.depth * 14 }}
                    onClick={() => toggleGroupCollapse(row.groupKey)}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleGroupVisibility(row.layerIds, !row.allVisible);
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white shrink-0"
                    >
                      {row.allVisible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-zinc-600" />
                      )}
                    </button>
                    {isCollapsed ? (
                      <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
                    )}
                    {isCollapsed ? (
                      <Folder className="w-3.5 h-3.5 text-[#E5A93C]/90 shrink-0" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C] shrink-0" />
                    )}
                    <span className="truncate font-semibold flex-1">{row.name}</span>
                    <span className="text-[9px] font-mono-tabular text-zinc-500">
                      {row.layerIds.length}
                    </span>
                  </div>
                );
              }

              const { layer, depth } = row;
              const isSelected = selectedSet.has(layer.id);
              const isPhotoSubSelected = isSelected && selectedClipTarget === 'photo';
              const isBoxSelected = isSelected && !isPhotoSubSelected;
              const isDragOver = dragOverId === layer.id && dragLayerId !== layer.id;
              const hasFx =
                Boolean(layer.hasEffects) ||
                layer.stroke.enabled ||
                layer.shadow.enabled ||
                Boolean(layer.colorOverlay?.enabled);
              const fxTitle =
                layer.effectsSummary ||
                [
                  layer.stroke.enabled ? 'Stroke' : '',
                  layer.shadow.enabled ? 'Drop Shadow' : '',
                  layer.colorOverlay?.enabled ? 'Color Overlay' : '',
                ]
                  .filter(Boolean)
                  .join(', ');
              const clipPhoto = layer.type === 'clip_box' ? layer.clippedPhoto : null;

              return (
                <React.Fragment key={layer.id}>
                  {/* Clipped Photo Sub-Row (clicking targets ONLY the photo for Delete/Edit!) */}
                  {clipPhoto && (
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClipPhoto(layer.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onOpenLayerContextMenu(e.clientX, e.clientY, layer.id);
                      }}
                      style={{ paddingLeft: 22 + depth * 14 }}
                      className={`flex items-center gap-1.5 pr-2 py-1 text-[11px] cursor-pointer transition-colors ${
                        isPhotoSubSelected
                          ? 'bg-sky-500/25 text-white ring-1 ring-inset ring-sky-400/60'
                          : isSelected
                          ? 'bg-[#E5A93C]/12 text-zinc-100'
                          : 'bg-[#16161b] text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                      title="Click to select ONLY clipped photo (Delete removes photo only, keeps box!)"
                    >
                      <CornerDownRight className="w-3 h-3 text-[#E5A93C] shrink-0" />
                      <img
                        src={clipPhoto.src}
                        alt={clipPhoto.photoName}
                        referrerPolicy="no-referrer"
                        decoding="async"
                        loading="lazy"
                        className={`w-6 h-4 object-cover rounded-[2px] shrink-0 border ${
                          layer.slotOrientation === 'portrait' ? 'border-yellow-400' : 'border-sky-400/70'
                        }`}
                      />
                      {layer.photoMask?.enabled && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onSelectMaskTarget) onSelectMaskTarget(layer.id, 'photo');
                            else onSelectClipPhoto(layer.id);
                          }}
                          title={
                            layer.photoMask.inverted
                              ? 'Photo Hide-All Mask (Alt+Mask) — Click to paint WHITE to reveal (press X to toggle Black/White)'
                              : 'Photo Mask — Click to paint BLACK to hide (press X to toggle Black/White)'
                          }
                          className={`w-3.5 h-4 rounded-[2px] border shrink-0 cursor-pointer transition-shadow ${
                            isPhotoSubSelected ? 'ring-1 ring-white ring-offset-1 ring-offset-black' : ''
                          } ${
                            layer.photoMask.inverted
                              ? 'bg-black border-[#E5A93C]'
                              : 'bg-white border-sky-400'
                          }`}
                        />
                      )}
                      <span className="truncate flex-1 font-medium text-[10.5px]">
                        {clipPhoto.photoName}
                      </span>
                      {clipPhoto.isSmartObject && (
                        <span className="text-[8px] font-mono-tabular px-1 bg-sky-500/20 text-sky-300 rounded-sm shrink-0">
                          SO
                        </span>
                      )}
                    </div>
                  )}

                  {/* Base Layer / Placeholder Box Row */}
                  <div
                    ref={(el) => {
                      if (el) rowRefs.current.set(layer.id, el);
                      else rowRefs.current.delete(layer.id);
                    }}
                    draggable={layer.type !== 'background'}
                    onDragStart={(e) => {
                      setDragLayerId(layer.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', layer.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragLayerId || layer.type === 'background') return;
                      e.preventDefault();
                      setDragOverId(layer.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === layer.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragLayerId && dragLayerId !== layer.id && layer.type !== 'background') {
                        onReorderLayer(dragLayerId, layer.id);
                      }
                      setDragLayerId(null);
                      setDragOverId(null);
                    }}
                    onDragEnd={() => {
                      setDragLayerId(null);
                      setDragOverId(null);
                    }}
                    onClick={(e) => {
                      if (e.shiftKey) onSelectLayer(layer.id, 'range');
                      else if (e.ctrlKey || e.metaKey) onSelectLayer(layer.id, 'toggle');
                      else onSelectLayer(layer.id, 'single');
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenLayerContextMenu(e.clientX, e.clientY, layer.id);
                    }}
                    onDoubleClick={() => startRename(layer)}
                    style={{ paddingLeft: 8 + depth * 14 }}
                    className={`group flex items-center gap-1.5 pr-2 py-1.5 text-xs transition-colors cursor-pointer ${
                      isBoxSelected
                        ? 'bg-[#E5A93C]/22 text-white'
                        : 'text-zinc-300 hover:bg-white/[0.05]'
                    } ${isDragOver ? 'border-t-2 border-t-[#E5A93C]' : ''}`}
                  >
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSingleLayer(layer.id, { visible: !layer.visible }, true);
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white shrink-0"
                    >
                      {layer.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-zinc-600" />
                      )}
                    </button>

                    <GripVertical
                      className={`w-3 h-3 shrink-0 ${
                        layer.type === 'background'
                          ? 'text-transparent'
                          : 'text-zinc-600 group-hover:text-zinc-400 cursor-grab'
                      }`}
                    />

                    {layer.isClippingMask && (
                      <CornerDownRight className="w-3 h-3 text-[#E5A93C] shrink-0" />
                    )}

                    {getLayerThumb(layer)}

                    {/* Real Photoshop Layer Mask Thumbnail (White Reveal-All / Black Alt+Mask Hide-All!) */}
                    {layer.hasLayerMask && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onSelectMaskTarget) onSelectMaskTarget(layer.id, 'slot');
                          else onSelectLayer(layer.id, 'single');
                        }}
                        title={
                          layer.layerMaskInverted
                            ? 'Hide-All Mask (Alt+Mask) — Click to paint WHITE to reveal (press X to toggle Black/White)'
                            : 'Reveal-All Mask — Click to paint BLACK to hide (press X to toggle Black/White)'
                        }
                        className={`w-4 h-5 rounded-[2px] border shrink-0 cursor-pointer transition-shadow ${
                          isBoxSelected ? 'ring-1 ring-white ring-offset-1 ring-offset-black' : ''
                        } ${
                          layer.layerMaskInverted
                            ? 'bg-black border-[#E5A93C]'
                            : 'bg-white border-sky-400'
                        }`}
                      />
                    )}

                    <div className="flex-1 min-w-0">
                      {renamingId === layer.id ? (
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(layer.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(layer.id);
                            if (e.key === 'Escape') setRenamingId(null);
                            e.stopPropagation();
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full px-1 py-0 text-[11px] bg-[#0D0D0F] text-white border border-[#E5A93C] rounded outline-none"
                        />
                      ) : (
                        <div className="truncate text-[11px] font-medium leading-tight flex items-center gap-1">
                          <span className="truncate">{layer.name}</span>
                        </div>
                      )}
                      <div className="text-[9px] font-mono-tabular text-zinc-500 truncate leading-tight mt-0.5">
                        {layer.type === 'clip_box'
                          ? `${layer.slotOrientation === 'portrait' ? 'Portrait box' : 'Landscape box'}${
                              clipPhoto ? ' · clipped' : ' · empty'
                            }`
                          : layer.isShapeLayer
                          ? `shape · ${layer.opacity}%`
                          : `${layer.type} · ${layer.opacity}%`}
                      </div>
                    </div>

                    {hasFx && (
                      <span
                        title={`Layer Style: ${fxTitle}`}
                        className="text-[9px] font-serif italic font-bold px-1 text-[#E5A93C] border border-[#E5A93C]/35 bg-[#E5A93C]/10 rounded-sm shrink-0"
                      >
                        fx
                      </span>
                    )}

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateSingleLayer(layer.id, { locked: !layer.locked }, true);
                      }}
                      className={`p-0.5 shrink-0 ${
                        layer.locked
                          ? 'text-[#E5A93C]'
                          : 'text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-zinc-300'
                      }`}
                    >
                      {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    </button>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </>
      )}

      {/* Pinned Photoshop-Style Layers Footer Bar */}
      <div className="h-9 shrink-0 flex items-center justify-between px-3 bg-[#141417] border-t border-white/10">
        <span className="text-[9px] font-mono-tabular text-zinc-500 whitespace-nowrap">
          Alt+Mask = Hide all
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => onAddLayerMaskWithBrush(e.altKey)}
            disabled={!primaryLayer || primaryLayer.type === 'background'}
            title="Click: White Layer Mask (paint black to hide) · Alt+Click: Black Hide-All Mask (paint white to reveal)"
            className="p-1.5 rounded text-zinc-300 hover:text-[#E5A93C] hover:bg-white/10 disabled:opacity-30 transition-colors"
          >
            <ScanEye className="w-4 h-4" />
          </button>
          <button
            onClick={onAddTextLayer}
            title="New Text Layer ABOVE selected (T)"
            className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Type className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onNewEmptyLayer}
            title="New Empty Brush Layer ABOVE selected"
            className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button
            onClick={onDuplicateSelected}
            disabled={multiCount === 0}
            title="Duplicate Layer"
            className="p-1.5 rounded text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onDeleteSelected}
            disabled={multiCount === 0}
            title={
              selectedClipTarget === 'photo'
                ? 'Remove Clipped Photo Only (keeps placeholder box)'
                : 'Delete Selected Layer(s)'
            }
            className="p-1.5 rounded text-zinc-300 hover:text-rose-400 hover:bg-rose-500/15 disabled:opacity-30 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const LayersPanel = React.memo(LayersPanelInner);
