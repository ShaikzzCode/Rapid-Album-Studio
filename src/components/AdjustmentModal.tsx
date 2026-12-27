import React from 'react';
import { X } from 'lucide-react';
import { AdjustmentLayerConfig, AdjustmentType, AlbumLayer } from '../types/album';

interface AdjustmentModalProps {
  layer: AlbumLayer | null;
  open: boolean;
  onClose: () => void;
  onUpdate: (next: AdjustmentLayerConfig) => void;
}

export const ADJUSTMENT_LABELS: Record<AdjustmentType, string> = {
  'brightness-contrast': 'Brightness / Contrast',
  levels: 'Levels',
  curves: 'Curves (RGB Spline)',
  exposure: 'Exposure',
  'hue-saturation': 'Hue / Saturation',
  'color-balance': 'Color Balance',
  'black-white': 'Black & White',
  'photo-filter': 'Photo Filter',
};

export const AdjustmentModal: React.FC<AdjustmentModalProps> = ({
  layer,
  open,
  onClose,
  onUpdate,
}) => {
  if (!open || !layer || !layer.adjustment) return null;
  const adj = layer.adjustment;
  const patch = (p: Partial<AdjustmentLayerConfig>) => onUpdate({ ...adj, ...p });

  const curvePts = adj.curvePoints || [
    { x: 0, y: 0 },
    { x: 0.25, y: 0.25 },
    { x: 0.5, y: 0.5 },
    { x: 0.75, y: 0.75 },
    { x: 1, y: 1 },
  ];

  const handleCurveClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    // Snap closest interior point
    const next = curvePts.map((pt) => ({ ...pt }));
    let bestIdx = 1;
    let bestD = Infinity;
    for (let i = 1; i < next.length - 1; i++) {
      const d = Math.abs(next[i].x - x);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    next[bestIdx] = { x: next[bestIdx].x, y };
    patch({ curvePoints: next });
  };

  const curveSvgPath = curvePts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${(p.x * 180).toFixed(1)} ${((1 - p.y) * 180).toFixed(1)}`)
    .join(' ');

  return (
    <div
      className="fixed inset-0 z-[9980] bg-black/50 flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-[340px] rounded-lg bg-[#1b1b20] border border-white/15 shadow-2xl overflow-hidden text-zinc-100">
        <div className="px-3.5 py-2.5 bg-[#141418] border-b border-white/10 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold">{ADJUSTMENT_LABELS[adj.kind]}</div>
            <div className="text-[9.5px] text-zinc-400">Non-destructive Adjustment Layer</div>
          </div>
          <button onClick={onClose} className="p-1 text-zinc-400 hover:text-white rounded">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-[11px]">
          {adj.kind === 'brightness-contrast' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Brightness</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.brightness ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={adj.brightness ?? 0}
                  onChange={(e) => patch({ brightness: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Contrast</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.contrast ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={100}
                  value={adj.contrast ?? 0}
                  onChange={(e) => patch({ contrast: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {adj.kind === 'levels' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Black Point</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.blackPoint ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={180}
                  value={adj.blackPoint ?? 0}
                  onChange={(e) => patch({ blackPoint: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Midtone Gamma</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{(adj.gamma ?? 1).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.05}
                  value={adj.gamma ?? 1}
                  onChange={(e) => patch({ gamma: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>White Point</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.whitePoint ?? 255}</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={255}
                  value={adj.whitePoint ?? 255}
                  onChange={(e) => patch({ whitePoint: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {adj.kind === 'curves' && (
            <div className="space-y-2 flex flex-col items-center">
              <div className="text-[10px] text-zinc-400">Click anywhere on the grid to shape RGB tone curve:</div>
              <svg
                width={180}
                height={180}
                onClick={handleCurveClick}
                className="bg-[#0e0e12] border border-white/15 rounded cursor-crosshair"
              >
                {[45, 90, 135].map((g) => (
                  <React.Fragment key={g}>
                    <line x1={g} y1={0} x2={g} y2={180} stroke="rgba(255,255,255,0.08)" />
                    <line x1={0} y1={g} x2={180} y2={g} stroke="rgba(255,255,255,0.08)" />
                  </React.Fragment>
                ))}
                <line x1={0} y1={180} x2={180} y2={0} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 3" />
                <path d={curveSvgPath} fill="none" stroke="#E5A93C" strokeWidth={2} />
                {curvePts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x * 180}
                    cy={(1 - p.y) * 180}
                    r={4}
                    fill="#ffffff"
                    stroke="#E5A93C"
                    strokeWidth={1.5}
                  />
                ))}
              </svg>
              <button
                type="button"
                onClick={() =>
                  patch({
                    curvePoints: [
                      { x: 0, y: 0 },
                      { x: 0.25, y: 0.25 },
                      { x: 0.5, y: 0.5 },
                      { x: 0.75, y: 0.75 },
                      { x: 1, y: 1 },
                    ],
                  })
                }
                className="text-[10px] text-zinc-400 hover:text-white underline"
              >
                Reset Curve
              </button>
            </div>
          )}

          {adj.kind === 'exposure' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Exposure (stops)</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{(adj.exposure ?? 0).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={-2.5}
                  max={2.5}
                  step={0.05}
                  value={adj.exposure ?? 0}
                  onChange={(e) => patch({ exposure: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Gamma Correction</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{(adj.expGamma ?? 1).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={adj.expGamma ?? 1}
                  onChange={(e) => patch({ expGamma: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {adj.kind === 'hue-saturation' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Hue</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.hue ?? 0}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={adj.hue ?? 0}
                  onChange={(e) => patch({ hue: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Saturation</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.saturation ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={adj.saturation ?? 0}
                  onChange={(e) => patch({ saturation: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Lightness</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.lightness ?? 0}</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  value={adj.lightness ?? 0}
                  onChange={(e) => patch({ lightness: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}

          {adj.kind === 'color-balance' && (
            <>
              {(['cbMidtones', 'cbShadows', 'cbHighlights'] as const).map((zone) => {
                const label = zone.replace('cb', '');
                const vals = adj[zone] || [0, 0, 0];
                return (
                  <div key={zone} className="space-y-1 pt-1 border-t border-white/8 first:border-t-0">
                    <div className="text-[10px] font-semibold text-zinc-400 uppercase">{label}</div>
                    {(['Cyan–Red', 'Magenta–Green', 'Yellow–Blue'] as const).map((ch, idx) => (
                      <label key={ch} className="flex items-center gap-2 text-[10px]">
                        <span className="w-24 text-zinc-300">{ch}</span>
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          value={vals[idx]}
                          onChange={(e) => {
                            const next: [number, number, number] = [...vals] as [number, number, number];
                            next[idx] = Number(e.target.value);
                            patch({ [zone]: next });
                          }}
                          className="studio-slider flex-1"
                        />
                        <span className="w-7 text-right font-mono-tabular">{vals[idx]}</span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </>
          )}

          {adj.kind === 'black-white' && (
            <div className="text-[10.5px] text-zinc-400 leading-snug">
              Converts layers underneath into crisp monochrome studio black &amp; white while keeping every original photo intact.
            </div>
          )}

          {adj.kind === 'photo-filter' && (
            <>
              <label className="flex items-center justify-between">
                <span>Tint Color</span>
                <input
                  type="color"
                  value={adj.filterColor || '#EC8A00'}
                  onChange={(e) => patch({ filterColor: e.target.value })}
                  className="w-7 h-5 rounded border border-white/25 bg-transparent"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span>Density</span>
                  <span className="font-mono-tabular text-[#E5A93C]">{adj.filterDensity ?? 25}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={adj.filterDensity ?? 25}
                  onChange={(e) => patch({ filterDensity: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
              </label>
            </>
          )}
        </div>

        <div className="px-3.5 py-2 bg-[#141418] border-t border-white/10 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1 rounded text-xs font-semibold bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

/** Converts an AdjustmentLayerConfig into a fast GPU CSS filter string applied over layers below */
export function adjustmentToCssFilter(adj?: AdjustmentLayerConfig | null): string {
  if (!adj) return 'none';
  if (adj.kind === 'brightness-contrast') {
    const b = 1 + (adj.brightness ?? 0) / 100;
    const c = 1 + (adj.contrast ?? 0) / 100;
    return `brightness(${Math.max(0.1, b).toFixed(2)}) contrast(${Math.max(0.1, c).toFixed(2)})`;
  }
  if (adj.kind === 'levels') {
    const gamma = adj.gamma ?? 1;
    const span = Math.max(20, (adj.whitePoint ?? 255) - (adj.blackPoint ?? 0));
    const c = 255 / span;
    const b = Math.max(0.25, Math.min(2.5, (1 / Math.max(0.3, gamma))));
    return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)})`;
  }
  if (adj.kind === 'curves') {
    const pts = adj.curvePoints;
    if (!pts || pts.length < 3) return 'none';
    const mid = pts[Math.floor(pts.length / 2)].y;
    const b = Math.max(0.35, Math.min(2, 1 + (mid - 0.5) * 1.4));
    const lo = pts[1].y;
    const hi = pts[pts.length - 2].y;
    const c = Math.max(0.4, Math.min(2, 1 + (hi - lo - 0.5) * 1.6));
    return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)})`;
  }
  if (adj.kind === 'exposure') {
    const b = Math.pow(2, adj.exposure ?? 0) * (1 / Math.max(0.4, adj.expGamma ?? 1));
    return `brightness(${Math.max(0.15, Math.min(4, b)).toFixed(2)})`;
  }
  if (adj.kind === 'hue-saturation') {
    const h = adj.hue ?? 0;
    const s = 1 + (adj.saturation ?? 0) / 100;
    const l = 1 + (adj.lightness ?? 0) / 100;
    return `hue-rotate(${h}deg) saturate(${Math.max(0, s).toFixed(2)}) brightness(${Math.max(0.1, l).toFixed(2)})`;
  }
  if (adj.kind === 'black-white') {
    return 'grayscale(1) contrast(1.06)';
  }
  if (adj.kind === 'photo-filter') {
    const d = (adj.filterDensity ?? 25) / 100;
    return `sepia(${(d * 0.8).toFixed(2)}) saturate(${(1 + d * 0.35).toFixed(2)})`;
  }
  return 'none';
}
