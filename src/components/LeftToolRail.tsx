import React, { useRef } from 'react';
import {
  ArrowLeftRight,
  Bandage,
  BoxSelect,
  Brush,
  CircleDashed,
  Eraser,
  Grid,
  Lasso,
  MousePointer2,
  Pentagon,
  Ruler,
  ScanSearch,
  Square,
  Type,
} from 'lucide-react';
import { ToolMode } from '../types/album';

interface LeftToolRailProps {
  tool: ToolMode;
  showGuides: boolean;
  showRulers: boolean;
  foregroundColor: string;
  backgroundColor: string;
  onSelectTool: (tool: ToolMode) => void;
  onChangeForegroundColor: (color: string) => void;
  onChangeBackgroundColor: (color: string) => void;
  onSwapColors: () => void;
  onResetColors: () => void;
  onToggleGuides: () => void;
  onToggleRulers: () => void;
  onOpenSheetSize: () => void;
  onAddDecorBox: () => void;
}

export const LeftToolRail: React.FC<LeftToolRailProps> = ({
  tool,
  showGuides,
  showRulers,
  foregroundColor,
  backgroundColor,
  onSelectTool,
  onChangeForegroundColor,
  onChangeBackgroundColor,
  onSwapColors,
  onResetColors,
  onToggleGuides,
  onToggleRulers,
  onOpenSheetSize,
  onAddDecorBox,
}) => {
  const fgInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  const btn = (active: boolean) =>
    `w-8 h-8 flex items-center justify-center rounded transition-colors ${
      active
        ? 'bg-[#E5A93C] text-[#0D0D0F] shadow'
        : 'text-zinc-400 hover:text-white hover:bg-white/10'
    }`;

  return (
    <aside className="w-10 shrink-0 bg-[#18181B] border-r border-white/10 flex flex-col items-center py-2 gap-1 select-none z-20">
      <button
        onClick={() => onSelectTool('move')}
        title="Move Tool (V) · Hold Spacebar to pan · Hold Alt to Eyedrop"
        className={btn(tool === 'move')}
      >
        <MousePointer2 className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool(tool === 'marquee_rect' ? 'marquee_ellipse' : 'marquee_rect')}
        title="Marquee Selection Tool — Click to toggle Rectangular / Elliptical (M / Shift+M)"
        className={btn(tool === 'marquee_rect' || tool === 'marquee_ellipse')}
      >
        {tool === 'marquee_ellipse' ? (
          <CircleDashed className="w-4 h-4" />
        ) : (
          <BoxSelect className="w-4 h-4" />
        )}
      </button>

      <button
        onClick={() => onSelectTool(tool === 'lasso' ? 'lasso_poly' : 'lasso')}
        title="Lasso Selection Tool — Click to toggle Freehand / Polygonal (L / Shift+L) · Shift Add · Alt Subtract · Ctrl+D Deselect"
        className={btn(tool === 'lasso' || tool === 'lasso_poly')}
      >
        {tool === 'lasso_poly' ? (
          <Pentagon className="w-4 h-4" />
        ) : (
          <Lasso className="w-4 h-4" />
        )}
      </button>

      <button
        onClick={() => onSelectTool('patch')}
        title="Patch Tool (J) — Select blemish & drag onto clean texture for luminance-matched healing"
        className={btn(tool === 'patch')}
      >
        <Bandage className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool('brush')}
        title="Brush Tool (B) · [ ] Size up to 800px · Alt+Click Eyedropper"
        className={btn(tool === 'brush')}
      >
        <Brush className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool('eraser')}
        title="Eraser Tool (E) · [ ] Size up to 800px · Shift+F5 Hardness/Feather"
        className={btn(tool === 'eraser')}
      >
        <Eraser className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool('text')}
        title="Text Tool (T)"
        className={btn(tool === 'text')}
      >
        <Type className="w-4 h-4" />
      </button>

      <button
        onClick={onAddDecorBox}
        title="Add Decor Box Layer (editable color, same rules as normal layers)"
        className="w-8 h-8 flex flex-col items-center justify-center rounded text-zinc-300 hover:text-[#E5A93C] hover:bg-white/10 transition-colors"
      >
        <Square className="w-3.5 h-3.5 fill-current/25" />
        <span className="text-[7px] font-semibold leading-none mt-0.5">Decor</span>
      </button>

      <button
        onClick={() => onSelectTool('zoom')}
        title="Zoom Tool (Z) · Alt+Scroll zoom"
        className={btn(tool === 'zoom')}
      >
        <ScanSearch className="w-4 h-4" />
      </button>

      <div className="w-6 h-px bg-white/10 my-1" />

      <button
        onClick={onToggleGuides}
        title="Toggle Guidelines (Ctrl+H)"
        className={btn(showGuides)}
      >
        <Grid className="w-3.5 h-3.5" />
      </button>

      <button
        onClick={onToggleRulers}
        title="Toggle Rulers (Ctrl+R)"
        className={btn(showRulers)}
      >
        <Ruler className="w-3.5 h-3.5" />
      </button>

      {/* Bottom Photoshop-style Foreground / Background Color Swatches + Swap (X) + Default (D) */}
      <div className="mt-auto flex flex-col items-center gap-1.5 pb-1">
        <div className="relative w-8 h-8 shrink-0">
          {/* Background Swatch (bottom-right) */}
          <button
            type="button"
            onClick={() => bgInputRef.current?.click()}
            title={`Background Color (${backgroundColor.toUpperCase()})`}
            style={{ backgroundColor }}
            className="absolute right-0 bottom-0 w-5 h-5 rounded-[2px] border border-zinc-300/80 shadow-sm hover:ring-1 hover:ring-[#E5A93C]"
          />
          {/* Foreground Swatch (top-left, overlapping) */}
          <button
            type="button"
            onClick={() => fgInputRef.current?.click()}
            title={`Foreground / Brush Color (${foregroundColor.toUpperCase()}) · Hold Alt+Click on canvas to pick`}
            style={{ backgroundColor: foregroundColor }}
            className="absolute left-0 top-0 w-5 h-5 rounded-[2px] border border-white shadow ring-1 ring-black/60 hover:ring-[#E5A93C]"
          />
          {/* Swap arrows (top-right) */}
          <button
            type="button"
            onClick={onSwapColors}
            title="Switch Foreground & Background Colors (X)"
            className="absolute -top-1 -right-1 w-3.5 h-3.5 rounded-sm bg-[#18181B] text-zinc-300 hover:text-[#E5A93C] flex items-center justify-center border border-white/15"
          >
            <ArrowLeftRight className="w-2.5 h-2.5 -rotate-45" />
          </button>
          {/* Default B/W tiny reset icon (bottom-left) */}
          <button
            type="button"
            onClick={onResetColors}
            title="Default Foreground & Background Colors (D)"
            className="absolute -bottom-0.5 -left-0.5 w-3 h-3 flex items-center justify-center"
          >
            <span className="relative w-2.5 h-2.5 block">
              <span className="absolute right-0 bottom-0 w-1.5 h-1.5 bg-white border border-black/60" />
              <span className="absolute left-0 top-0 w-1.5 h-1.5 bg-black border border-white/70" />
            </span>
          </button>
          <input
            ref={fgInputRef}
            type="color"
            value={foregroundColor}
            onChange={(e) => onChangeForegroundColor(e.target.value)}
            className="sr-only"
          />
          <input
            ref={bgInputRef}
            type="color"
            value={backgroundColor}
            onChange={(e) => onChangeBackgroundColor(e.target.value)}
            className="sr-only"
          />
        </div>

        <button
          onClick={onOpenSheetSize}
          title="Sheet Size & DPI (Ctrl+Alt+I)"
          className="w-8 h-6 flex items-center justify-center rounded text-[9px] font-mono-tabular font-semibold text-zinc-400 hover:text-[#E5A93C] hover:bg-white/10 transition-colors"
        >
          DPI
        </button>
      </div>
    </aside>
  );
};
