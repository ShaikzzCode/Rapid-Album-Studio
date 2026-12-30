import React, { useState } from 'react';
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  Check,
  FlipHorizontal,
  FlipVertical,
  Italic,
  Maximize2,
  Minus,
  Plus,
  Redo2,
  Settings,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  AlbumLayer,
  BrushSettings,
  ShapeKind,
  ShapeToolOptions,
  SheetSpec,
  ToolMode,
} from '../types/album';
import { GoogleFontPicker } from './GoogleFontPicker';
import { CAPTION_CATEGORIES } from '../data/captions';

interface TopToolbarProps {
  spec: SheetSpec;
  tool: ToolMode;
  brushSettings: BrushSettings;
  selectedLayer: AlbumLayer | null;
  canUndo: boolean;
  canRedo: boolean;
  zoomMode: 'fit' | 'custom';
  zoomPercent: number;
  showGuides: boolean;
  showRulers: boolean;
  guidesLocked?: boolean;
  snapEnabled?: boolean;
  selectionCombineOp?: 'replace' | 'add' | 'subtract' | 'intersect';
  selectionFeather?: number;
  isExporting: 'psd' | 'jpg' | null;
  onSelectTool: (t: ToolMode) => void;
  onChangeBrush: (patch: Partial<BrushSettings>) => void;
  onChangeSelectionOp?: (op: 'replace' | 'add' | 'subtract' | 'intersect') => void;
  onChangeSelectionFeather?: (feather: number) => void;
  onOpenBrushPopup: () => void;
  onUpdateLayer: (id: string, patch: Partial<AlbumLayer>, commit?: boolean) => void;
  onAlignLayer: (dir: 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom') => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenPhotosFolder: () => void;
  onOpenPsdFolder: () => void;
  onCreateNewPsd: () => void;
  onAddClipBox: (orientation: 'portrait' | 'landscape') => void;
  onAddDecorBox: () => void;
  onOpenSettings: () => void;
  onOpenSheetSize: () => void;
  onOpenHueSat?: () => void;
  onOpenSearchRecords?: () => void;
  onToggleGuides: () => void;
  onToggleGuidesLocked?: () => void;
  onToggleSnap?: () => void;
  onToggleRulers: () => void;
  onAddGuide: (orientation: 'v' | 'h') => void;
  onOpenNewGuideDialog?: () => void;
  onApplyAlbumSheetGuides?: () => void;
  onApplyMarginGuides?: () => void;
  onAddCaption?: (text: string) => void;
  onClearGuides: () => void;
  onZoomFit: () => void;
  onZoom100: () => void;
  onZoomStep: (delta: number) => void;
  onShuffleRefit: () => void;
  onAddText: () => void;
  onSavePsd?: () => void;
  onSaveAsPsd?: () => void;
  onOpenAutoAlbum?: () => void;
  onRequestExitApp?: () => void;
  hasActiveDoc?: boolean;
  onExportPsd: () => void;
  onExportJpg: () => void;
  autoSelect?: boolean;
  autoSelectTarget?: 'layer' | 'group';
  onChangeAutoSelect?: (val: boolean) => void;
  onChangeAutoSelectTarget?: (target: 'layer' | 'group') => void;
  wandOptions?: {
    sampleSize: 1 | 3 | 5 | 11;
    tolerance: number;
    contiguous: boolean;
    antiAlias: boolean;
    sampleAllLayers?: boolean;
    autoEnhance?: boolean;
    objectFinder?: boolean;
  };
  onChangeWandOptions?: (patch: Partial<{
    sampleSize: 1 | 3 | 5 | 11;
    tolerance: number;
    contiguous: boolean;
    antiAlias: boolean;
    sampleAllLayers: boolean;
    autoEnhance: boolean;
    objectFinder: boolean;
  }>) => void;
  onSelectSubject?: () => void;
  shapeOptions?: ShapeToolOptions;
  onChangeShapeOptions?: (patch: Partial<ShapeToolOptions>) => void;
}

export const TopToolbar: React.FC<TopToolbarProps> = ({
  spec,
  tool,
  brushSettings,
  selectedLayer,
  canUndo,
  canRedo,
  zoomMode,
  zoomPercent,
  showGuides,
  showRulers,
  guidesLocked = false,
  snapEnabled = true,
  selectionCombineOp = 'replace',
  selectionFeather = 0,
  isExporting,
  onSelectTool,
  onChangeBrush,
  onChangeSelectionOp,
  onChangeSelectionFeather,
  onOpenBrushPopup,
  onUpdateLayer,
  onAlignLayer,
  onUndo,
  onRedo,
  onOpenPhotosFolder,
  onOpenPsdFolder,
  onCreateNewPsd,
  onAddClipBox,
  onAddDecorBox,
  onOpenSettings,
  onOpenSheetSize,
  onOpenHueSat,
  onOpenSearchRecords,
  onToggleGuides,
  onToggleGuidesLocked,
  onToggleSnap,
  onToggleRulers,
  onAddGuide,
  onOpenNewGuideDialog,
  onApplyAlbumSheetGuides,
  onApplyMarginGuides,
  onAddCaption,
  onClearGuides,
  onZoomFit,
  onZoom100,
  onZoomStep,
  onShuffleRefit,
  onAddText,
  onSavePsd,
  onSaveAsPsd,
  onOpenAutoAlbum,
  onRequestExitApp,
  hasActiveDoc = true,
  onExportPsd,
  onExportJpg,
  autoSelect = true,
  autoSelectTarget = 'layer',
  onChangeAutoSelect,
  onChangeAutoSelectTarget,
  wandOptions = { sampleSize: 1, tolerance: 32, contiguous: true, antiAlias: true, sampleAllLayers: false, autoEnhance: true, objectFinder: true },
  onChangeWandOptions,
  onSelectSubject,
  shapeOptions = {
    kind: 'rounded_rect',
    fillColor: '#e5a93c',
    fillEnabled: true,
    strokeColor: '#ffffff',
    strokeWidth: 0,
    strokeDash: 'solid',
    cornerRadius: 24,
    polygonSides: 6,
    starIndent: 0,
  },
  onChangeShapeOptions,
}) => {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [activeCaptionCat, setActiveCaptionCat] = useState<string>(CAPTION_CATEGORIES[0].id);

  const menuItem = (
    label: string,
    shortcut: string | undefined,
    onClick: () => void,
    disabled = false
  ) => (
    <button
      disabled={disabled}
      onClick={() => {
        if (disabled) return;
        onClick();
        setOpenMenu(null);
      }}
      className="w-full flex items-center justify-between gap-6 px-3 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F] disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
    >
      <span>{label}</span>
      {shortcut && <span className="font-mono-tabular text-[10px] opacity-70">{shortcut}</span>}
    </button>
  );

  return (
    <header className="relative shrink-0 bg-[#18181B] border-b border-white/10 select-none z-[600]">
      {/* Row 1: Classic Photoshop Menu Bar */}
      <div className="relative z-20 h-8 flex items-center justify-between px-3 border-b border-white/8 bg-[#141417]">
        <div className="flex items-center gap-1 relative">
          <span className="text-[12px] font-semibold text-white tracking-tight mr-3 whitespace-nowrap">
            RapidAlbum Studio
          </span>

          {openMenu && (
            <div className="fixed inset-0 z-[610]" onClick={() => setOpenMenu(null)} />
          )}

          {/* File Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
              title="File menu — New PSD, folders, and exports"
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'file' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              File
            </button>
            {openMenu === 'file' && (
              <div className="absolute left-0 top-full mt-0.5 z-[620] w-60 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem('New Sheet…', 'Ctrl+N', onCreateNewPsd)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Open Photos Folder…', '', onOpenPhotosFolder)}
                {menuItem('Load PSD Templates Folder…', '', onOpenPsdFolder)}
                <div className="my-1 border-t border-white/10" />
                {onSavePsd &&
                  menuItem(
                    isExporting === 'psd' ? 'Saving…' : 'Save',
                    'Ctrl+S',
                    onSavePsd,
                    !hasActiveDoc || isExporting !== null
                  )}
                {onSaveAsPsd &&
                  menuItem(
                    'Save As…',
                    'Ctrl+Shift+S',
                    onSaveAsPsd,
                    !hasActiveDoc || isExporting !== null
                  )}
                <div className="my-1 border-t border-white/10" />
                {menuItem(
                  isExporting === 'psd' ? 'Exporting PSD…' : 'Export Layered .PSD',
                  '',
                  onExportPsd,
                  !hasActiveDoc || isExporting !== null
                )}
                {menuItem(
                  isExporting === 'jpg' ? 'Exporting…' : 'Export JPG',
                  '',
                  onExportJpg,
                  !hasActiveDoc || isExporting !== null
                )}
                {onRequestExitApp && (
                  <>
                    <div className="my-1 border-t border-white/10" />
                    {menuItem('Exit', 'Alt+F4', onRequestExitApp)}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Edit Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
              title="Edit menu — Undo, Redo, Transform & Brushes"
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'edit' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              Edit
            </button>
            {openMenu === 'edit' && (
              <div className="absolute left-0 top-full mt-0.5 z-[620] w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem('Undo', 'Ctrl+Z', onUndo)}
                {menuItem('Redo', 'Ctrl+Y', onRedo)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Free Transform', 'Ctrl+T', () => onSelectTool('transform'))}
                {menuItem('Brush Feather / Opacity', 'Shift+F5', onOpenBrushPopup)}
                {menuItem('Shuffle / Re-fit Photos', '', onShuffleRefit)}
              </div>
            )}
          </div>

          {/* Image Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'image' ? null : 'image')}
              title="Image menu — Sheet size, DPI, Hue/Sat & layers"
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'image' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              Image
            </button>
            {openMenu === 'image' && (
              <div className="absolute left-0 top-full mt-0.5 z-[620] w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem('Sheet Size & DPI…', 'Ctrl+Alt+I', onOpenSheetSize)}
                {onOpenHueSat && menuItem('Hue/Saturation…', 'Ctrl+U', onOpenHueSat)}
                {onOpenSearchRecords && menuItem('Search Records…', '', onOpenSearchRecords)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Add Decor Box Layer', '', onAddDecorBox)}
                {menuItem('Add Text Layer', 'T', onAddText)}
              </div>
            )}
          </div>

          {/* View Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
              title="View menu — Guides, margins, rulers & zoom"
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'view' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              View
            </button>
            {openMenu === 'view' && (
              <div className="absolute left-0 top-full mt-0.5 z-[620] w-64 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem(showGuides ? '✓ Show Guides' : 'Show Guides', 'Ctrl+;', onToggleGuides)}
                {onToggleGuidesLocked &&
                  menuItem(
                    guidesLocked ? '✓ Lock Guides' : 'Lock Guides',
                    'Ctrl+Alt+;',
                    onToggleGuidesLocked
                  )}
                {onToggleSnap &&
                  menuItem(
                    snapEnabled ? '✓ Snap (Magnetic)' : 'Snap (Magnetic)',
                    'Ctrl+Shift+;',
                    onToggleSnap
                  )}
                {menuItem(showRulers ? '✓ Show Rulers' : 'Show Rulers', 'Ctrl+R', onToggleRulers)}
                <div className="my-1 border-t border-white/10" />
                {onOpenNewGuideDialog &&
                  menuItem('New Guide…', '', onOpenNewGuideDialog)}
                {onApplyAlbumSheetGuides &&
                  menuItem('Album Sheet Guides (Margin + Crease)', '', onApplyAlbumSheetGuides)}
                {onApplyMarginGuides &&
                  menuItem('Margin (1.0" Guides)', '7 guides', onApplyMarginGuides)}
                {menuItem('Add Vertical Guide (50%)', '', () => onAddGuide('v'))}
                {menuItem('Add Horizontal Guide (50%)', '', () => onAddGuide('h'))}
                {menuItem('Clear Guides', '', onClearGuides)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Fit on Screen', 'Ctrl+0', onZoomFit)}
                {menuItem('100% Zoom', 'Ctrl+1', onZoom100)}
              </div>
            )}
          </div>

          {/* Captions Menu (right next to View — exact categories from Rapid Album.jsx) */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'captions' ? null : 'captions')}
              title="Insert ready-made wedding caption text layers"
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'captions' ? 'bg-white/12 text-[#E5A93C]' : 'text-zinc-300'
              }`}
            >
              Captions
            </button>
            {openMenu === 'captions' && (
              <div className="absolute left-0 top-full mt-0.5 z-[620] w-[430px] max-w-[90vw] bg-[#1e1e23] border border-white/15 rounded shadow-2xl flex overflow-hidden">
                <div className="w-32 shrink-0 border-r border-white/10 bg-[#16161a] py-1">
                  {CAPTION_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCaptionCat(cat.id)}
                      className={`w-full px-3 py-1.5 text-left text-[11px] flex items-center justify-between transition-colors ${
                        activeCaptionCat === cat.id
                          ? 'bg-[#E5A93C] text-[#0D0D0F] font-semibold'
                          : 'text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{cat.label}</span>
                      <span className="text-[9px] font-mono-tabular opacity-75">
                        {cat.captions.length}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="flex-1 max-h-72 overflow-y-auto py-1">
                  {(
                    CAPTION_CATEGORIES.find((c) => c.id === activeCaptionCat) ||
                    CAPTION_CATEGORIES[0]
                  ).captions.map((cap, idx) => (
                    <button
                      key={`${activeCaptionCat}-${idx}`}
                      type="button"
                      onClick={() => {
                        onAddCaption?.(cap);
                        setOpenMenu(null);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F] transition-colors truncate"
                      title={cap}
                    >
                      {cap}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right summary & Exports */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenSheetSize}
            title="Click to change Sheet Size & DPI (Ctrl+Alt+I)"
            className="text-[11px] font-mono-tabular text-zinc-300 hover:text-[#E5A93C] px-2 py-0.5 rounded bg-white/5 border border-white/8 transition-colors whitespace-nowrap"
          >
            {spec.widthInches}×{spec.heightInches} in · {spec.dpi} DPI ({Math.round(spec.widthInches * spec.dpi)}×{Math.round(spec.heightInches * spec.dpi)} px)
          </button>

          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            className="p-1 rounded text-zinc-300 hover:text-white hover:bg-white/10 disabled:opacity-30"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-white/10 mx-0.5" />

          {onOpenAutoAlbum && (
            <button
              onClick={onOpenAutoAlbum}
              title="Open Auto Album Sheets Setup & Planner"
              className="flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Auto Album</span>
            </button>
          )}

          <button
            onClick={onOpenSettings}
            title="Studio Settings (Theme & Default Paths)"
            className="flex items-center gap-1 px-2 py-0.5 text-[11px] rounded text-zinc-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-[#E5A93C]" />
            <span>Settings</span>
          </button>
        </div>
      </div>

      {/* Row 2: Contextual Photoshop Tool Options Bar */}
      <div className="relative z-10 min-h-10 py-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 overflow-visible bg-[#1b1b1f]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {(tool === 'brush' || tool === 'eraser') && (
            <>
              <span className="text-[11px] font-semibold text-[#E5A93C]">
                {tool === 'eraser' ? 'Eraser' : 'Brush'}
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">Size</span>
                <input
                  type="range"
                  min={1}
                  max={2000}
                  value={Math.min(2000, brushSettings.size)}
                  onChange={(e) => onChangeBrush({ size: Number(e.target.value) })}
                  className="studio-slider w-20"
                />
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={brushSettings.size}
                  onChange={(e) =>
                    onChangeBrush({
                      size: Math.max(1, Math.min(2000, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-14 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-zinc-100 text-right outline-none"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">Hard</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={brushSettings.hardness}
                  onChange={(e) => onChangeBrush({ hardness: Number(e.target.value) })}
                  className="studio-slider w-12"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.hardness}%
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">Op</span>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={brushSettings.opacity}
                  onChange={(e) => onChangeBrush({ opacity: Number(e.target.value) })}
                  className="studio-slider w-12"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.opacity}%
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">Flow</span>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={brushSettings.flow ?? 100}
                  onChange={(e) => onChangeBrush({ flow: Number(e.target.value) })}
                  className="studio-slider w-12"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.flow ?? 100}%
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-zinc-400">Feather</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={brushSettings.feather}
                  onChange={(e) => onChangeBrush({ feather: Number(e.target.value) })}
                  className="studio-slider w-12"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.feather}%
                </span>
              </div>
              {tool === 'brush' && (
                <input
                  type="color"
                  value={brushSettings.color}
                  onChange={(e) => onChangeBrush({ color: e.target.value })}
                  className="w-5 h-5 rounded border border-white/25 bg-transparent cursor-pointer"
                  title="Brush color (default black)"
                />
              )}
              <button
                onClick={onOpenBrushPopup}
                className="flex items-center gap-1 px-2 py-0.5 text-[10.5px] bg-white/10 hover:bg-[#E5A93C] hover:text-[#0D0D0F] text-zinc-100 rounded transition-colors whitespace-nowrap"
                title="Open Brush Presets & Custom PNG Brushes (Shift+F5)"
              >
                <SlidersHorizontal className="w-3 h-3" />
                {brushSettings.presetId === 'custom' && brushSettings.customBrushName
                  ? brushSettings.customBrushName.slice(0, 12)
                  : 'Brushes / PNG'}
              </button>
            </>
          )}

          {tool === 'transform' && selectedLayer && selectedLayer.type !== 'background' && (
            <>
              <span className="text-[11px] font-semibold text-[#E5A93C]">Transform</span>
              {(
                [
                  ['X', 'x', selectedLayer.x],
                  ['Y', 'y', selectedLayer.y],
                  ['W', 'width', selectedLayer.width],
                  ['H', 'height', selectedLayer.height],
                  ['°', 'rotation', selectedLayer.rotation],
                ] as const
              ).map(([lbl, key, val]) => (
                <label key={key} className="flex items-center gap-1 text-[10px] text-zinc-400">
                  <span>{lbl}</span>
                  <input
                    type="number"
                    value={Math.round(val)}
                    onChange={(e) =>
                      onUpdateLayer(
                        selectedLayer.id,
                        { [key]: Number(e.target.value) || 0 },
                        true
                      )
                    }
                    className="w-12 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                  />
                </label>
              ))}
              <button
                onClick={() =>
                  onUpdateLayer(selectedLayer.id, { flipX: !selectedLayer.flipX }, true)
                }
                title="Flip Horizontal"
                className="p-1 rounded text-zinc-300 hover:bg-white/10"
              >
                <FlipHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() =>
                  onUpdateLayer(selectedLayer.id, { flipY: !selectedLayer.flipY }, true)
                }
                title="Flip Vertical"
                className="p-1 rounded text-zinc-300 hover:bg-white/10"
              >
                <FlipVertical className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onSelectTool('move')}
                className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-emerald-500 text-zinc-950 font-semibold rounded"
              >
                <Check className="w-3 h-3" /> Done
              </button>
              <button
                onClick={() => {
                  onUndo();
                  onSelectTool('move');
                }}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10"
                title="Cancel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {tool === 'move' && (
            <>
              <span className="text-[11px] font-medium text-zinc-300">Move</span>
              <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
                <label
                  title="Auto-select top layer or group under cursor; drag empty workspace to rubber-band select"
                  className="flex items-center gap-1 text-[10.5px] text-zinc-200 cursor-pointer select-none whitespace-nowrap"
                >
                  <input
                    type="checkbox"
                    checked={autoSelect}
                    onChange={(e) => onChangeAutoSelect?.(e.target.checked)}
                    className="w-3 h-3 accent-[#E5A93C] rounded cursor-pointer"
                  />
                  <span>Auto-Select:</span>
                </label>
                <select
                  value={autoSelectTarget}
                  disabled={!autoSelect}
                  onChange={(e) =>
                    onChangeAutoSelectTarget?.(e.target.value as 'layer' | 'group')
                  }
                  title="Auto-Select target mode (Layer or Group)"
                  className="bg-[#111114] border border-white/15 rounded text-[10px] text-zinc-100 px-1 py-0.5 outline-none disabled:opacity-40"
                >
                  <option value="layer">Layer</option>
                  <option value="group">Group</option>
                </select>
              </div>
              <div className="flex items-center gap-0.5 border-l border-white/10 pl-2">
                <button
                  onClick={() => onAlignLayer('left')}
                  disabled={!selectedLayer}
                  title="Align Left"
                  className="p-1 text-zinc-400 hover:text-white hover:bg-white/10 rounded disabled:opacity-30"
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onAlignLayer('centerH')}
                  disabled={!selectedLayer}
                  title="Align Center Horizontal"
                  className="p-1 text-zinc-400 hover:text-white hover:bg-white/10 rounded disabled:opacity-30"
                >
                  <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onAlignLayer('right')}
                  disabled={!selectedLayer}
                  title="Align Right"
                  className="p-1 text-zinc-400 hover:text-white hover:bg-white/10 rounded disabled:opacity-30"
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onAlignLayer('centerV')}
                  disabled={!selectedLayer}
                  title="Align Center Vertical"
                  className="p-1 text-zinc-400 hover:text-white hover:bg-white/10 rounded disabled:opacity-30"
                >
                  <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
                </button>
              </div>
              <button
                onClick={onShuffleRefit}
                title="Shuffle & re-fit clipped photos across sheet slots"
                className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-200 bg-white/8 hover:bg-white/14 border border-white/10 rounded whitespace-nowrap"
              >
                <Shuffle className="w-3 h-3 text-[#E5A93C]" />
                Shuffle / Re-fit
              </button>
            </>
          )}

          {/* Always show Google Fonts bar when a text layer is selected OR Text tool active */}
          {(tool === 'text' || selectedLayer?.type === 'text') && (
            <>
              <div className="h-4 w-px bg-white/10" />
              <GoogleFontPicker
                value={selectedLayer?.fontFamily || 'Cormorant Garamond'}
                onChange={(fontFamily) => {
                  if (selectedLayer?.type === 'text') {
                    onUpdateLayer(selectedLayer.id, { fontFamily }, true);
                  }
                }}
              />
              {selectedLayer?.type === 'text' && (
                <>
                  <input
                    type="number"
                    min={10}
                    max={220}
                    value={selectedLayer.fontSize || 42}
                    onChange={(e) =>
                      onUpdateLayer(
                        selectedLayer.id,
                        { fontSize: Math.max(10, Math.min(220, Number(e.target.value) || 32)) },
                        true
                      )
                    }
                    title="Font Size"
                    className="w-12 px-1 py-0.5 text-[11px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                  />
                  <select
                    value={selectedLayer.fontWeight || 400}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, { fontWeight: Number(e.target.value) }, true)
                    }
                    title="Font Weight"
                    className="bg-[#111114] border border-white/15 rounded text-[10px] text-zinc-100 px-1 py-0.5 outline-none"
                  >
                    <option value={400}>Regular</option>
                    <option value={500}>Medium</option>
                    <option value={600}>SemiBold</option>
                    <option value={700}>Bold</option>
                  </select>
                  <button
                    onClick={() =>
                      onUpdateLayer(
                        selectedLayer.id,
                        {
                          fontStyle:
                            selectedLayer.fontStyle === 'italic' ? 'normal' : 'italic',
                        },
                        true
                      )
                    }
                    title="Italic"
                    className={`p-1 rounded ${
                      selectedLayer.fontStyle === 'italic'
                        ? 'bg-[#E5A93C] text-[#0D0D0F]'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onUpdateLayer(
                        selectedLayer.id,
                        {
                          textTransform:
                            selectedLayer.textTransform === 'uppercase' ? 'none' : 'uppercase',
                        },
                        true
                      )
                    }
                    title="All Caps (TT)"
                    className={`px-1 py-0.5 text-[10px] font-semibold rounded ${
                      selectedLayer.textTransform === 'uppercase'
                        ? 'bg-[#E5A93C] text-[#0D0D0F]'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    TT
                  </button>
                  <label className="flex items-center gap-0.5 text-[9.5px] text-zinc-400" title="Tracking / Letter Spacing (px)">
                    <span className="font-mono-tabular">VA</span>
                    <input
                      type="number"
                      min={-10}
                      max={100}
                      value={selectedLayer.letterSpacing ?? 0}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { letterSpacing: Math.max(-10, Math.min(100, Number(e.target.value) || 0)) },
                          true
                        )
                      }
                      className="w-10 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                  <label className="flex items-center gap-0.5 text-[9.5px] text-zinc-400" title="Line Height / Leading">
                    <span>↕</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.6}
                      max={4}
                      value={selectedLayer.lineHeight ?? 1.2}
                      onChange={(e) =>
                        onUpdateLayer(
                          selectedLayer.id,
                          { lineHeight: Math.max(0.6, Math.min(4, Number(e.target.value) || 1.2)) },
                          true
                        )
                      }
                      className="w-10 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                  <button
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, { textAlign: 'left' }, true)
                    }
                    title="Align text left"
                    className={`p-1 rounded ${
                      selectedLayer.textAlign === 'left'
                        ? 'bg-white/15 text-white'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, { textAlign: 'center' }, true)
                    }
                    title="Align text center"
                    className={`p-1 rounded ${
                      (selectedLayer.textAlign || 'center') === 'center'
                        ? 'bg-white/15 text-white'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, { textAlign: 'right' }, true)
                    }
                    title="Align text right"
                    className={`p-1 rounded ${
                      selectedLayer.textAlign === 'right'
                        ? 'bg-white/15 text-white'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <AlignRight className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="color"
                    value={selectedLayer.textColor || '#18181b'}
                    onChange={(e) =>
                      onUpdateLayer(selectedLayer.id, { textColor: e.target.value }, true)
                    }
                    title="Text Color"
                    className="w-5 h-5 rounded border border-white/25 bg-transparent cursor-pointer"
                  />
                </>
              )}
              <button
                onClick={onAddText}
                title="Add a new editable text layer (T)"
                className="px-2 py-0.5 text-[11px] bg-white/8 hover:bg-white/14 text-zinc-100 rounded whitespace-nowrap"
              >
                + New Text
              </button>
            </>
          )}

          {(tool === 'marquee_rect' ||
            tool === 'marquee_ellipse' ||
            tool === 'lasso' ||
            tool === 'lasso_poly') && (
            <div className="flex items-center gap-2 border-l border-white/10 pl-2">
              <span className="text-[11px] font-semibold text-[#E5A93C]">
                {tool === 'marquee_rect'
                  ? 'Rect Marquee'
                  : tool === 'marquee_ellipse'
                  ? 'Elliptical Marquee'
                  : tool === 'lasso_poly'
                  ? 'Polygonal Lasso'
                  : 'Lasso'}
              </span>
              <div className="flex items-center bg-[#111114] border border-white/10 rounded p-0.5 gap-0.5">
                {([
                  ['replace', 'New'],
                  ['add', 'Add'],
                  ['subtract', 'Sub'],
                  ['intersect', 'Int'],
                ] as const).map(([op, lbl]) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => onChangeSelectionOp?.(op)}
                    title={`${lbl} selection mode (Shift=Add, Alt=Subtract, Shift+Alt=Intersect)`}
                    className={`px-1.5 py-0.5 text-[10px] rounded-sm transition-colors ${
                      selectionCombineOp === op
                        ? 'bg-[#E5A93C] text-[#0D0D0F] font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1 text-[10px] text-zinc-400">
                <span>Feather</span>
                <input
                  type="number"
                  min={0}
                  max={250}
                  value={selectionFeather}
                  onChange={(e) =>
                    onChangeSelectionFeather?.(
                      Math.max(0, Math.min(250, Number(e.target.value) || 0))
                    )
                  }
                  className="w-11 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                />
                <span>px</span>
              </label>
            </div>
          )}

          {(tool === 'object_select' ||
            tool === 'quick_select' ||
            tool === 'magic_wand') && (
            <div className="flex flex-wrap items-center gap-2 border-l border-white/10 pl-2">
              <span className="text-[11px] font-semibold text-[#E5A93C] whitespace-nowrap">
                {tool === 'object_select'
                  ? 'Object Select'
                  : tool === 'quick_select'
                  ? 'Quick Select'
                  : 'Magic Wand'}
              </span>
              <div className="flex items-center bg-[#111114] border border-white/10 rounded p-0.5 gap-0.5">
                {([
                  ['replace', 'New'],
                  ['add', 'Add'],
                  ['subtract', 'Sub'],
                  ['intersect', 'Int'],
                ] as const).map(([op, lbl]) => (
                  <button
                    key={op}
                    type="button"
                    onClick={() => onChangeSelectionOp?.(op)}
                    title={`${lbl} selection mode (Shift=Add, Alt=Subtract, Shift+Alt=Intersect)`}
                    className={`px-1.5 py-0.5 text-[10px] rounded-sm transition-colors ${
                      selectionCombineOp === op
                        ? 'bg-[#E5A93C] text-[#0D0D0F] font-semibold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {tool === 'magic_wand' && (
                <>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                    <span>Sample</span>
                    <select
                      value={wandOptions.sampleSize}
                      onChange={(e) =>
                        onChangeWandOptions?.({
                          sampleSize: Number(e.target.value) as 1 | 3 | 5 | 11,
                        })
                      }
                      className="bg-[#111114] border border-white/15 rounded text-[10px] text-zinc-100 px-1 py-0.5 outline-none"
                    >
                      <option value={1}>Point</option>
                      <option value={3}>3×3</option>
                      <option value={5}>5×5</option>
                      <option value={11}>11×11</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                    <span>Tol</span>
                    <input
                      type="number"
                      min={0}
                      max={255}
                      value={wandOptions.tolerance}
                      onChange={(e) =>
                        onChangeWandOptions?.({
                          tolerance: Math.max(0, Math.min(255, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-11 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={wandOptions.contiguous}
                      onChange={(e) =>
                        onChangeWandOptions?.({ contiguous: e.target.checked })
                      }
                      className="w-3 h-3 accent-[#E5A93C]"
                    />
                    <span>Contiguous</span>
                  </label>
                </>
              )}

              {tool === 'quick_select' && (
                <>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                    <span>Size</span>
                    <input
                      type="number"
                      min={4}
                      max={400}
                      value={Math.min(400, Math.max(4, brushSettings.size))}
                      onChange={(e) =>
                        onChangeBrush({
                          size: Math.max(4, Math.min(400, Number(e.target.value) || 24)),
                        })
                      }
                      className="w-11 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={wandOptions.autoEnhance ?? true}
                      onChange={(e) =>
                        onChangeWandOptions?.({ autoEnhance: e.target.checked })
                      }
                      className="w-3 h-3 accent-[#E5A93C]"
                    />
                    <span>Auto-Enhance</span>
                  </label>
                </>
              )}

              {tool === 'object_select' && (
                <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={wandOptions.objectFinder ?? true}
                    onChange={(e) =>
                      onChangeWandOptions?.({ objectFinder: e.target.checked })
                    }
                    className="w-3 h-3 accent-[#E5A93C]"
                  />
                  <span>Object Finder</span>
                </label>
              )}

              <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={wandOptions.antiAlias}
                  onChange={(e) =>
                    onChangeWandOptions?.({ antiAlias: e.target.checked })
                  }
                  className="w-3 h-3 accent-[#E5A93C]"
                />
                <span>Anti-alias</span>
              </label>

              <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={wandOptions.sampleAllLayers ?? false}
                  onChange={(e) =>
                    onChangeWandOptions?.({ sampleAllLayers: e.target.checked })
                  }
                  className="w-3 h-3 accent-[#E5A93C]"
                />
                <span>All Layers</span>
              </label>

              <button
                type="button"
                onClick={onSelectSubject}
                title="Automatically detect & select the main foreground subject"
                className="px-2 py-0.5 text-[10px] font-semibold bg-[#2a2a33] hover:bg-[#E5A93C] hover:text-[#0D0D0F] text-zinc-100 border border-white/15 rounded transition-colors whitespace-nowrap"
              >
                Select Subject
              </button>
            </div>
          )}

          {tool === 'shape' && (
            <div className="flex flex-wrap items-center gap-2 border-l border-white/10 pl-2">
              <span className="text-[11px] font-semibold text-[#E5A93C] whitespace-nowrap">
                Shape (U)
              </span>
              <select
                value={shapeOptions.kind}
                onChange={(e) =>
                  onChangeShapeOptions?.({ kind: e.target.value as ShapeKind })
                }
                title="Select shape sub-tool"
                className="bg-[#111114] border border-white/15 rounded text-[10px] text-zinc-100 px-1.5 py-0.5 outline-none"
              >
                <option value="rect">Rectangle</option>
                <option value="rounded_rect">Rounded Rect</option>
                <option value="ellipse">Ellipse</option>
                <option value="triangle">Triangle</option>
                <option value="polygon">Polygon / Star</option>
                <option value="line">Line</option>
                <option value="heart">Heart</option>
                <option value="badge">Wedding Badge</option>
              </select>
              <label className="flex items-center gap-1 text-[10px] text-zinc-300 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={shapeOptions.fillEnabled}
                  onChange={(e) => onChangeShapeOptions?.({ fillEnabled: e.target.checked })}
                  className="w-3 h-3 accent-[#E5A93C]"
                />
                <span>Fill</span>
              </label>
              <input
                type="color"
                value={shapeOptions.fillColor}
                disabled={!shapeOptions.fillEnabled}
                onChange={(e) => onChangeShapeOptions?.({ fillColor: e.target.value })}
                title="Shape fill color"
                className="w-5 h-5 rounded border border-white/25 bg-transparent cursor-pointer disabled:opacity-35"
              />
              <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                <span>Stroke</span>
                <input
                  type="number"
                  min={0}
                  max={80}
                  value={shapeOptions.strokeWidth}
                  onChange={(e) =>
                    onChangeShapeOptions?.({
                      strokeWidth: Math.max(0, Math.min(80, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-10 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                />
              </label>
              <input
                type="color"
                value={shapeOptions.strokeColor}
                onChange={(e) => onChangeShapeOptions?.({ strokeColor: e.target.value })}
                title="Shape stroke color"
                className="w-5 h-5 rounded border border-white/25 bg-transparent cursor-pointer"
              />
              <select
                value={shapeOptions.strokeDash}
                onChange={(e) =>
                  onChangeShapeOptions?.({
                    strokeDash: e.target.value as 'solid' | 'dashed' | 'dotted',
                  })
                }
                className="bg-[#111114] border border-white/15 rounded text-[10px] text-zinc-100 px-1 py-0.5 outline-none"
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
                <option value="dotted">Dotted</option>
              </select>
              {shapeOptions.kind === 'rounded_rect' && (
                <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                  <span>R</span>
                  <input
                    type="number"
                    min={0}
                    max={400}
                    value={shapeOptions.cornerRadius}
                    onChange={(e) =>
                      onChangeShapeOptions?.({
                        cornerRadius: Math.max(0, Math.min(400, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-11 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                  />
                </label>
              )}
              {shapeOptions.kind === 'polygon' && (
                <>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                    <span>Sides</span>
                    <input
                      type="number"
                      min={3}
                      max={12}
                      value={shapeOptions.polygonSides}
                      onChange={(e) =>
                        onChangeShapeOptions?.({
                          polygonSides: Math.max(3, Math.min(12, Number(e.target.value) || 6)),
                        })
                      }
                      className="w-9 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-zinc-400 whitespace-nowrap">
                    <span>Star%</span>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={shapeOptions.starIndent}
                      onChange={(e) =>
                        onChangeShapeOptions?.({
                          starIndent: Math.max(0, Math.min(80, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-10 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-white text-center"
                    />
                  </label>
                </>
              )}
              <span className="text-[10px] text-zinc-500 whitespace-nowrap">
                Drag on sheet to draw clipping-ready vector shape
              </span>
            </div>
          )}

          {tool === 'zoom' && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-300 font-medium">Zoom</span>
              <span className="text-[11px] font-mono-tabular text-[#E5A93C]">
                {zoomMode === 'fit' ? 'Fit' : `${zoomPercent}%`}
              </span>
              <span className="text-[10px] text-zinc-500">
                Click zoom in · Alt+Click zoom out · Drag scrubby zoom
              </span>
            </div>
          )}
        </div>

        {/* Right Zoom + Export controls */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center bg-[#111114] border border-white/10 rounded p-0.5">
            <button
              onClick={() => onZoomStep(-15)}
              title="Zoom Out"
              className="p-1 text-zinc-400 hover:text-white rounded-sm hover:bg-white/10"
            >
              <Minus className="w-3 h-3" />
            </button>
            <button
              onClick={onZoomFit}
              title="Fit sheet inside workspace (Ctrl+0)"
              className={`px-1.5 py-0.5 text-[10px] font-medium rounded-sm flex items-center gap-1 ${
                zoomMode === 'fit' ? 'bg-[#2a2a31] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Maximize2 className="w-2.5 h-2.5" />
              Fit
            </button>
            <button
              onClick={onZoom100}
              title="Zoom to actual 100% scale (Ctrl+1)"
              className={`px-1.5 py-0.5 text-[10px] font-mono-tabular rounded-sm ${
                zoomMode === 'custom' && zoomPercent === 100
                  ? 'bg-[#2a2a31] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              100%
            </button>
            <button
              onClick={() => onZoomStep(15)}
              title="Zoom In"
              className="p-1 text-zinc-400 hover:text-white rounded-sm hover:bg-white/10"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
