import React, { useState } from 'react';
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  Check,
  Download,
  FileDown,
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
  Undo2,
  X,
} from 'lucide-react';
import {
  AlbumLayer,
  BrushSettings,
  SheetSpec,
  ToolMode,
} from '../types/album';
import { GoogleFontPicker } from './GoogleFontPicker';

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
  isExporting: 'psd' | 'jpg' | null;
  onSelectTool: (t: ToolMode) => void;
  onChangeBrush: (patch: Partial<BrushSettings>) => void;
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
  onToggleGuides: () => void;
  onToggleRulers: () => void;
  onAddGuide: (orientation: 'v' | 'h') => void;
  onClearGuides: () => void;
  onZoomFit: () => void;
  onZoom100: () => void;
  onZoomStep: (delta: number) => void;
  onShuffleRefit: () => void;
  onAddText: () => void;
  onExportPsd: () => void;
  onExportJpg: () => void;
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
  isExporting,
  onSelectTool,
  onChangeBrush,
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
  onToggleGuides,
  onToggleRulers,
  onAddGuide,
  onClearGuides,
  onZoomFit,
  onZoom100,
  onZoomStep,
  onShuffleRefit,
  onAddText,
  onExportPsd,
  onExportJpg,
}) => {
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  const menuItem = (label: string, shortcut: string | undefined, onClick: () => void) => (
    <button
      onClick={() => {
        onClick();
        setOpenMenu(null);
      }}
      className="w-full flex items-center justify-between gap-6 px-3 py-1.5 text-left text-[11px] text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F] transition-colors whitespace-nowrap"
    >
      <span>{label}</span>
      {shortcut && <span className="font-mono-tabular text-[10px] opacity-70">{shortcut}</span>}
    </button>
  );

  return (
    <header className="shrink-0 bg-[#18181B] border-b border-white/10 select-none z-30">
      {/* Row 1: Classic Photoshop Menu Bar */}
      <div className="h-8 flex items-center justify-between px-3 border-b border-white/8 bg-[#141417]">
        <div className="flex items-center gap-1 relative">
          <span className="text-[12px] font-semibold text-white tracking-tight mr-3 whitespace-nowrap">
            RapidAlbum Studio
          </span>

          {openMenu && (
            <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} />
          )}

          {/* File Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'file' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              File
            </button>
            {openMenu === 'file' && (
              <div className="absolute left-0 top-full mt-0.5 z-50 w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem('New Empty PSD…', 'Ctrl+N', onCreateNewPsd)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Open Photos Folder…', '', onOpenPhotosFolder)}
                {menuItem('Load PSD Templates Folder…', '', onOpenPsdFolder)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Export Layered .PSD', '', onExportPsd)}
                {menuItem('Export High-Res .JPG', '', onExportJpg)}
              </div>
            )}
          </div>

          {/* Edit Menu */}
          <div className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'edit' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              Edit
            </button>
            {openMenu === 'edit' && (
              <div className="absolute left-0 top-full mt-0.5 z-50 w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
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
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'image' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              Image
            </button>
            {openMenu === 'image' && (
              <div className="absolute left-0 top-full mt-0.5 z-50 w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem('Sheet Size & DPI…', 'Ctrl+Alt+I', onOpenSheetSize)}
                {onOpenHueSat && menuItem('Hue/Saturation…', 'Ctrl+U', onOpenHueSat)}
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
              className={`px-2 py-0.5 text-[11px] rounded hover:bg-white/10 ${
                openMenu === 'view' ? 'bg-white/12 text-white' : 'text-zinc-300'
              }`}
            >
              View
            </button>
            {openMenu === 'view' && (
              <div className="absolute left-0 top-full mt-0.5 z-50 w-56 py-1 bg-[#1e1e23] border border-white/15 rounded shadow-2xl">
                {menuItem(showGuides ? 'Hide Guidelines' : 'Show Guidelines', 'Ctrl+H', onToggleGuides)}
                {menuItem(showRulers ? 'Hide Rulers' : 'Show Rulers', 'Ctrl+R', onToggleRulers)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Add Vertical Guide (50%)', '', () => onAddGuide('v'))}
                {menuItem('Add Horizontal Guide (50%)', '', () => onAddGuide('h'))}
                {menuItem('Clear All Guides', '', onClearGuides)}
                <div className="my-1 border-t border-white/10" />
                {menuItem('Fit on Screen', 'Ctrl+0', onZoomFit)}
                {menuItem('100% Zoom', 'Ctrl+1', onZoom100)}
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
      <div className="h-10 flex items-center justify-between gap-3 px-3 overflow-x-auto bg-[#1b1b1f]">
        <div className="flex items-center gap-2.5 shrink-0">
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
                  max={800}
                  value={Math.min(800, brushSettings.size)}
                  onChange={(e) => onChangeBrush({ size: Number(e.target.value) })}
                  className="studio-slider w-20"
                />
                <input
                  type="number"
                  min={1}
                  max={800}
                  value={brushSettings.size}
                  onChange={(e) =>
                    onChangeBrush({
                      size: Math.max(1, Math.min(800, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-12 px-1 py-0.5 text-[10px] font-mono-tabular bg-[#111114] border border-white/15 rounded text-zinc-100 text-right outline-none"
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
                  className="studio-slider w-14"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.hardness}%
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
                  className="studio-slider w-14"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.feather}%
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
                  className="studio-slider w-14"
                />
                <span className="text-[10px] font-mono-tabular text-zinc-200 w-7">
                  {brushSettings.opacity}%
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
                      onUpdateLayer(selectedLayer.id, { textAlign: 'left' }, true)
                    }
                    className="p-1 text-zinc-300 hover:bg-white/10 rounded"
                  >
                    <AlignLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, { textAlign: 'center' }, true)
                    }
                    className="p-1 text-zinc-300 hover:bg-white/10 rounded"
                  >
                    <AlignCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      onUpdateLayer(selectedLayer.id, { textAlign: 'right' }, true)
                    }
                    className="p-1 text-zinc-300 hover:bg-white/10 rounded"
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
                className="px-2 py-0.5 text-[11px] bg-white/8 hover:bg-white/14 text-zinc-100 rounded whitespace-nowrap"
              >
                + New Text
              </button>
            </>
          )}

          {tool === 'zoom' && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-zinc-300 font-medium">Zoom</span>
              <span className="text-[11px] font-mono-tabular text-[#E5A93C]">
                {zoomMode === 'fit' ? 'Fit' : `${zoomPercent}%`}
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
              className={`px-1.5 py-0.5 text-[10px] font-medium rounded-sm flex items-center gap-1 ${
                zoomMode === 'fit' ? 'bg-[#2a2a31] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Maximize2 className="w-2.5 h-2.5" />
              Fit
            </button>
            <button
              onClick={onZoom100}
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

          <button
            onClick={onExportPsd}
            disabled={isExporting !== null}
            className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] rounded whitespace-nowrap disabled:opacity-50"
          >
            <FileDown className="w-3.5 h-3.5" />
            {isExporting === 'psd' ? 'Exporting PSD…' : 'Export Layered .PSD'}
          </button>

          <button
            onClick={onExportJpg}
            disabled={isExporting !== null}
            className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-white/8 hover:bg-white/14 text-zinc-100 border border-white/12 rounded whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {isExporting === 'jpg' ? 'Exporting…' : 'Export JPG'}
          </button>
        </div>
      </div>
    </header>
  );
};
