import React from 'react';
import {
  Brush,
  Crop,
  Eraser,
  Grid,
  MousePointer2,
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
  onSelectTool: (tool: ToolMode) => void;
  onToggleGuides: () => void;
  onToggleRulers: () => void;
  onOpenSheetSize: () => void;
  onAddDecorBox: () => void;
}

export const LeftToolRail: React.FC<LeftToolRailProps> = ({
  tool,
  showGuides,
  showRulers,
  onSelectTool,
  onToggleGuides,
  onToggleRulers,
  onOpenSheetSize,
  onAddDecorBox,
}) => {
  const btn = (active: boolean) =>
    `w-8 h-8 flex items-center justify-center rounded transition-colors ${
      active
        ? 'bg-[#E5A93C] text-[#0D0D0F] shadow'
        : 'text-zinc-400 hover:text-white hover:bg-white/10'
    }`;

  return (
    <aside className="w-10 shrink-0 bg-[#18181B] border-r border-white/10 flex flex-col items-center py-2 gap-1.5 select-none">
      <button
        onClick={() => onSelectTool('move')}
        title="Move Tool (V) · Hold Spacebar to pan"
        className={btn(tool === 'move')}
      >
        <MousePointer2 className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool('transform')}
        title="Free Transform / Resizer (Ctrl+T)"
        className={btn(tool === 'transform')}
      >
        <Crop className="w-4 h-4" />
      </button>

      <button
        onClick={() => onSelectTool('brush')}
        title="Brush Tool — Black default (B) · [ ] Size up to 800px · Shift+F5 Presets"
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
        title="Zoom Tool (Z)"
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

      <button
        onClick={onOpenSheetSize}
        title="Sheet Size & DPI (Ctrl+Alt+I)"
        className="mt-auto w-8 h-8 flex items-center justify-center rounded text-[9px] font-mono-tabular font-semibold text-zinc-400 hover:text-[#E5A93C] hover:bg-white/10 transition-colors"
      >
        DPI
      </button>
    </aside>
  );
};
