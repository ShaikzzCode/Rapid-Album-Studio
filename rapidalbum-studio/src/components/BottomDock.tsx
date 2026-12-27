import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  CircleSlash,
  FolderInput,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { AssetCategory, PhotoItem, StudioAsset } from '../types/album';

interface BottomDockProps {
  photos: PhotoItem[];
  selectedPhotoIds: Set<string>;
  usedPhotoIds: Set<string>;
  photoFolderName: string | null;
  isPolling: boolean;
  isMoving: boolean;
  clipAsSmartObject: boolean;
  assets: StudioAsset[];
  onToggleSmartObject: (val: boolean) => void;
  onOpenPhotosFolder: () => void;
  onFallbackUploadPhotos: (files: FileList) => void;
  onSelectPhoto: (id: string, mode: 'single' | 'toggle' | 'range') => void;
  onDoubleClickPhoto: (photoId: string) => void;
  onMarkPhotosUsed: (ids: string[], used: boolean) => void;
  onSelectAllUnused: () => void;
  onClearSelection: () => void;
  onMoveUsedToFolder: () => void;
  onMoveSelectedToNotUsed: () => void;
  onOpenAssetsFolder: (category: AssetCategory) => void;
  onApplyAsset: (asset: StudioAsset) => void;
}

type PhotoFilter = 'all' | 'unused' | 'portrait' | 'landscape' | 'hero';

const ASSET_TABS: Array<{ id: AssetCategory; label: string }> = [
  { id: 'masks', label: 'Masks' },
  { id: 'backgrounds', label: 'Backgrounds' },
  { id: 'stickers', label: 'Stickers / Clipart' },
  { id: 'overlays', label: 'Overlays' },
];

const ITEM_GAP = 10;

const BottomDockInner: React.FC<BottomDockProps> = ({
  photos,
  selectedPhotoIds,
  usedPhotoIds,
  photoFolderName,
  isPolling,
  isMoving,
  clipAsSmartObject,
  assets,
  onToggleSmartObject,
  onOpenPhotosFolder,
  onFallbackUploadPhotos,
  onSelectPhoto,
  onDoubleClickPhoto,
  onMarkPhotosUsed,
  onSelectAllUnused,
  onClearSelection,
  onMoveUsedToFolder,
  onMoveSelectedToNotUsed,
  onOpenAssetsFolder,
  onApplyAsset,
}) => {
  const [activeTab, setActiveTab] = useState<'images' | 'assets'>('images');
  const [photoFilter, setPhotoFilter] = useState<PhotoFilter>('all');
  const [assetSubTab, setAssetSubTab] = useState<AssetCategory>('masks');
  const [thumbHeight, setThumbHeight] = useState<number>(126);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(900);
  const [photoMenu, setPhotoMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    targetIds: string[];
  }>({ visible: false, x: 0, y: 0, targetIds: [] });

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => setViewportWidth(el.clientWidth || 900);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeTab]);

  // Non-passive mouse wheel listener: Scroll UP/DOWN resizes thumbnails; Shift+Scroll scrolls horizontally!
  useEffect(() => {
    const el = stripRef.current;
    if (!el || activeTab !== 'images') return;
    const onWheel = (e: WheelEvent) => {
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        return; // natural horizontal scrolling
      }
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 14 : -14;
      setThumbHeight((prev) => Math.max(88, Math.min(220, prev + delta)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activeTab]);

  const itemSlotWidth = Math.round(thumbHeight * 1.18);
  const dockHeight = Math.max(214, thumbHeight + 90);

  // Ordered selection map (1, 2, 3...) preserving exact user click order!
  const selectionOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 1;
    for (const id of selectedPhotoIds) {
      map.set(id, idx++);
    }
    return map;
  }, [selectedPhotoIds]);

  const filteredPhotos = useMemo(() => {
    switch (photoFilter) {
      case 'unused':
        return photos.filter((p) => !usedPhotoIds.has(p.id));
      case 'portrait':
        return photos.filter((p) => p.isPortrait);
      case 'landscape':
        return photos.filter((p) => !p.isPortrait);
      case 'hero':
        return photos.filter((p) => p.isHighlight);
      default:
        return photos;
    }
  }, [photos, photoFilter, usedPhotoIds]);

  const counts = useMemo(() => {
    let portrait = 0;
    let highlight = 0;
    let used = 0;
    for (const p of photos) {
      if (p.isPortrait) portrait++;
      if (p.isHighlight) highlight++;
      if (usedPhotoIds.has(p.id)) used++;
    }
    return {
      total: photos.length,
      portrait,
      landscape: photos.length - portrait,
      highlight,
      used,
      unused: photos.length - used,
    };
  }, [photos, usedPhotoIds]);

  const stride = itemSlotWidth + ITEM_GAP;
  const totalWidth = filteredPhotos.length * stride;
  const startIdx = Math.max(0, Math.floor(scrollLeft / stride) - 4);
  const endIdx = Math.min(
    filteredPhotos.length,
    Math.ceil((scrollLeft + viewportWidth) / stride) + 6
  );
  const virtualSlice = filteredPhotos.slice(startIdx, endIdx);

  const visibleAssets = useMemo(
    () => assets.filter((a) => a.category === assetSubTab),
    [assets, assetSubTab]
  );

  return (
    <section
      className="shrink-0 flex flex-col bg-[#161619] border-t border-white/10 transition-[height] duration-75"
      style={{ height: dockHeight }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFallbackUploadPhotos(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Toolbar */}
      <div className="h-9 shrink-0 flex items-center justify-between gap-2 px-3 bg-[#1B1B1F] border-b border-white/8 overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0 h-full">
          <button
            onClick={() => setActiveTab('images')}
            className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'images'
                ? 'border-[#E5A93C] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Images</span>
            <span className="font-mono-tabular text-[10px] text-zinc-400">{counts.total}</span>
          </button>

          <button
            onClick={() => setActiveTab('assets')}
            className={`h-full px-2.5 flex items-center gap-1.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'assets'
                ? 'border-[#E5A93C] text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Assets</span>
          </button>
        </div>

        {activeTab === 'images' ? (
          <div className="flex items-center gap-1.5 shrink-0">
            {isPolling && (
              <span className="flex items-center gap-1 text-[10px] font-mono-tabular text-emerald-400 whitespace-nowrap">
                <RefreshCw className="w-3 h-3 animate-spin" style={{ animationDuration: '6s' }} />
                {photoFolderName}
              </span>
            )}

            <button
              onClick={onOpenPhotosFolder}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] rounded whitespace-nowrap"
            >
              <FolderOpen className="w-3 h-3" />
              Open Folder
            </button>

            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-300 hover:text-white hover:bg-white/10 border border-white/10 rounded whitespace-nowrap"
            >
              <Upload className="w-3 h-3" />
              Add Files
            </button>

            <label
              className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#121215] border border-white/10 text-[10px] text-zinc-200 cursor-pointer select-none whitespace-nowrap"
              title="Clip photos as real Photoshop Smart Objects (uncropped original embedded)"
            >
              <input
                type="checkbox"
                checked={clipAsSmartObject}
                onChange={(e) => onToggleSmartObject(e.target.checked)}
                className="accent-[#E5A93C] w-3 h-3"
              />
              Smart Object
            </label>

            <div className="flex items-center gap-0.5 bg-[#121215] p-0.5 rounded border border-white/8">
              {(
                [
                  ['all', `All(${counts.total})`],
                  ['unused', `Free(${counts.unused})`],
                  ['portrait', `P(${counts.portrait})`],
                  ['landscape', `L(${counts.landscape})`],
                  ['hero', `Hero(${counts.highlight})`],
                ] as Array<[PhotoFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => {
                    setPhotoFilter(key);
                    if (stripRef.current) stripRef.current.scrollLeft = 0;
                    setScrollLeft(0);
                  }}
                  className={`px-1.5 py-0.5 text-[10px] font-medium rounded-sm whitespace-nowrap ${
                    photoFilter === key
                      ? 'bg-[#2a2a32] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              onClick={onMoveUsedToFolder}
              disabled={counts.used === 0 || isMoving}
              className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-emerald-500/12 hover:bg-emerald-500/22 text-emerald-300 border border-emerald-500/25 rounded whitespace-nowrap disabled:opacity-35"
            >
              <FolderInput className="w-3 h-3" />
              Used→folder
            </button>

            <button
              onClick={onMoveSelectedToNotUsed}
              disabled={selectedPhotoIds.size === 0 || isMoving}
              className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-rose-500/12 hover:bg-rose-500/22 text-rose-300 border border-rose-500/25 rounded whitespace-nowrap disabled:opacity-35"
            >
              <FolderInput className="w-3 h-3" />
              Sel→not used
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-[#121215] p-0.5 rounded border border-white/8">
              {ASSET_TABS.map((sub) => (
                <button
                  key={sub.id}
                  onClick={() => setAssetSubTab(sub.id)}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-sm whitespace-nowrap ${
                    assetSubTab === sub.id
                      ? 'bg-[#E5A93C] text-[#0D0D0F]'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => onOpenAssetsFolder(assetSubTab)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white/8 hover:bg-white/14 text-zinc-200 border border-white/12 rounded whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C]" />
              Load Folder
            </button>
          </div>
        )}
      </div>

      {/* Body */}
      {activeTab === 'images' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-3 py-1 text-[10px] text-zinc-400 border-b border-white/[0.04] shrink-0">
            <div className="flex items-center gap-3.5">
              <span className="font-mono-tabular text-zinc-200 font-semibold whitespace-nowrap">
                Total images: <span className="text-white">{counts.total}</span> · Used:{' '}
                <span className="text-emerald-400">{counts.used}</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-2.5 h-2.5 border-[2.5px] border-[#facc15] rounded-[1px]" />
                Portrait
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-2.5 h-2.5 border border-zinc-400 rounded-[1px]" />
                Landscape
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block w-2.5 h-2.5 border-[2.5px] border-[#ef4444] rounded-[1px]" />
                Hero
              </span>
              <span className="text-zinc-500 hidden xl:inline">
                Scroll to resize · Shift+Scroll pan · Ctrl/Shift select
              </span>
            </div>

            <div className="flex items-center gap-3 font-mono-tabular shrink-0">
              <button onClick={onSelectAllUnused} className="text-zinc-300 hover:text-[#E5A93C]">
                Select unused
              </button>
              {selectedPhotoIds.size > 0 && (
                <button onClick={onClearSelection} className="text-[#E5A93C] hover:underline">
                  Clear ({selectedPhotoIds.size})
                </button>
              )}
            </div>
          </div>

          <div
            ref={stripRef}
            onScroll={(e) => setScrollLeft((e.target as HTMLDivElement).scrollLeft)}
            className="flex-1 overflow-x-auto overflow-y-hidden px-3 py-2 relative"
            title="Scroll up/down to resize thumbnails · Shift+Scroll to scroll horizontally"
          >
            {filteredPhotos.length === 0 ? (
              <div className="h-full flex items-center justify-center gap-3 text-xs text-zinc-500">
                <span>
                  {photos.length === 0
                    ? 'No photos loaded yet. Open a local folder to start.'
                    : 'No photos match this filter.'}
                </span>
                <button
                  onClick={onOpenPhotosFolder}
                  className="px-3 py-1.5 bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] font-semibold rounded"
                >
                  Open Photos Folder
                </button>
              </div>
            ) : (
              <div className="relative" style={{ width: totalWidth, height: thumbHeight }}>
                {virtualSlice.map((photo, localIdx) => {
                  const index = startIdx + localIdx;
                  const selOrder = selectionOrderMap.get(photo.id);
                  const isSelected = selOrder !== undefined;
                  const isUsed = usedPhotoIds.has(photo.id);

                  let borderStyle = '1px solid rgba(255,255,255,0.22)';
                  if (photo.isHighlight) borderStyle = '3px solid #ef4444';
                  else if (photo.isPortrait) borderStyle = '3px solid #facc15';

                  return (
                    <div
                      key={photo.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-rapid-photo', photo.id);
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={(e) => {
                        if (e.shiftKey) onSelectPhoto(photo.id, 'range');
                        else if (e.ctrlKey || e.metaKey) onSelectPhoto(photo.id, 'toggle');
                        else onSelectPhoto(photo.id, 'single');
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onDoubleClickPhoto(photo.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const ids = selectedPhotoIds.has(photo.id)
                          ? Array.from(selectedPhotoIds)
                          : [photo.id];
                        if (!selectedPhotoIds.has(photo.id)) {
                          onSelectPhoto(photo.id, 'single');
                        }
                        setPhotoMenu({
                          visible: true,
                          x: e.clientX,
                          y: e.clientY,
                          targetIds: ids,
                        });
                      }}
                      className={`group absolute top-0 rounded-[3px] cursor-pointer overflow-hidden ${
                        isSelected
                          ? 'ring-2 ring-[#E5A93C] ring-offset-2 ring-offset-[#161619]'
                          : ''
                      }`}
                      style={{
                        left: index * stride,
                        width: itemSlotWidth,
                        height: thumbHeight - 2,
                        border: borderStyle,
                        backgroundColor: '#0e0e11',
                      }}
                      title={`${photo.name} (${photo.width}×${photo.height})`}
                    >
                      <img
                        src={photo.thumbnailSrc}
                        alt={photo.name}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-contain bg-[#0b0b0d] ${
                          isUsed ? 'opacity-40 grayscale-[35%]' : 'opacity-100'
                        }`}
                      />

                      {photo.isHighlight && (
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 bg-[#ef4444] text-white text-[9px] font-bold tracking-wider rounded-[2px]">
                          HERO
                        </span>
                      )}

                      {photo.isPortrait && (
                        <span
                          className={`absolute top-1 ${
                            photo.isHighlight ? 'left-12' : 'left-1'
                          } px-1 py-0.5 bg-[#facc15] text-zinc-950 text-[8px] font-bold rounded-[2px]`}
                        >
                          P
                        </span>
                      )}

                      {isSelected && (
                        <span
                          title={`Selection order #${selOrder}`}
                          className="absolute top-1 right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#E5A93C] text-[#0D0D0F] text-[10px] font-mono-tabular font-bold flex items-center justify-center shadow"
                        >
                          {selOrder}
                        </span>
                      )}

                      {isUsed && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <span className="px-2 py-0.5 bg-[#0D0D0F]/85 border border-white/25 text-zinc-200 text-[10px] font-mono-tabular font-semibold tracking-wider rounded-[2px]">
                            USED
                          </span>
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-between gap-1">
                        <span className="text-[9px] font-mono-tabular text-zinc-100 truncate">
                          {photo.name}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-x-auto overflow-y-hidden px-3 py-3 flex items-center gap-3">
          {visibleAssets.map((asset) => (
            <button
              key={asset.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-rapid-asset', asset.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onApplyAsset(asset)}
              className="group relative shrink-0 w-[138px] h-[126px] rounded border border-white/10 hover:border-[#E5A93C] bg-[#101013] overflow-hidden flex flex-col transition-all"
            >
              <div
                className={`flex-1 w-full flex items-center justify-center overflow-hidden p-2 ${
                  asset.category === 'stickers' || asset.category === 'masks'
                    ? 'alpha-checker'
                    : ''
                }`}
              >
                <img
                  src={asset.src}
                  alt={asset.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-full object-contain"
                />
              </div>
              <div className="w-full px-2 py-1 bg-[#1b1b1f] border-t border-white/8 text-[10px] font-medium text-zinc-200 truncate text-left">
                {asset.name}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Filmstrip Right-Click Context Menu */}
      {photoMenu.visible && (
        <div
          className="fixed inset-0 z-50"
          onMouseDown={() => setPhotoMenu((p) => ({ ...p, visible: false }))}
          onContextMenu={(e) => {
            e.preventDefault();
            setPhotoMenu((p) => ({ ...p, visible: false }));
          }}
        >
          <div
            style={{
              left: Math.min(photoMenu.x, window.innerWidth - 210),
              top: Math.max(8, Math.min(photoMenu.y, window.innerHeight - 160)),
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed w-48 py-1.5 bg-[#1f1f24] border border-white/15 rounded-md shadow-2xl"
          >
            <div className="px-3 py-1 text-[10px] font-mono-tabular text-zinc-400 border-b border-white/10 mb-1">
              {photoMenu.targetIds.length} photo(s) selected
            </div>
            <button
              onClick={() => {
                onMarkPhotosUsed(photoMenu.targetIds, true);
                setPhotoMenu((p) => ({ ...p, visible: false }));
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mark as Used
            </button>
            <button
              onClick={() => {
                onMarkPhotosUsed(photoMenu.targetIds, false);
                setPhotoMenu((p) => ({ ...p, visible: false }));
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F]"
            >
              <CircleSlash className="w-3.5 h-3.5" />
              Mark as Not Used
            </button>
            <div className="my-1 border-t border-white/10" />
            <button
              onClick={() => {
                onDoubleClickPhoto(photoMenu.targetIds[0]);
                setPhotoMenu((p) => ({ ...p, visible: false }));
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-zinc-200 hover:bg-[#E5A93C] hover:text-[#0D0D0F]"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Clip into Selected Slot
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export const BottomDock = React.memo(BottomDockInner);
