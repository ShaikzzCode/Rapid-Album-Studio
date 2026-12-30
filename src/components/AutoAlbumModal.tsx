import React, { useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowLeft,
  CheckCircle2,
  FolderOpen,
  FolderOutput,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { AlbumSheet, PhotoItem, PsdTemplateItem, StudioAsset } from '../types/album';
import {
  AutoSheetPlan,
  AutoSideLayoutOption,
  buildSmartAlbumPlan,
  buildSpecFromSize,
  classifyAutoPhoto,
  getAvailableSideLayouts,
  materializeSheetFromPlan,
  summarizeSidePhotos,
} from '../utils/autoAlbumPlanner';
import { buildSheetJpgBytes, buildSheetPsdBuffer } from '../utils/psdEngine';

interface AutoAlbumModalProps {
  open: boolean;
  photos: PhotoItem[];
  photoFolderName: string | null;
  loadedLayouts: PsdTemplateItem[];
  backgroundAssets: StudioAsset[];
  hasSettingsBgPath: boolean;
  clipAsSmartObject: boolean;
  onLoadPhotosFolder: () => void;
  onLoadBackgroundsFolder: (saveToSettings: boolean) => void;
  onGeneratedSheets: (sheets: AlbumSheet[], usedIds: string[], savedDir?: string | null) => void;
  onClose: () => void;
}

interface DragChipRef {
  sheetId: string;
  side: 'left' | 'right';
  photoId: string;
}

const OUTPUT_DIR_KEY = 'rapidalbum_auto_output_dir';

function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') ? '\\' : '/';
  const cleanBase = base.replace(/[\\/]+$/, '');
  return [cleanBase, ...parts.map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ''))].join(sep);
}

export const AutoAlbumModal: React.FC<AutoAlbumModalProps> = ({
  open,
  photos,
  photoFolderName,
  loadedLayouts,
  backgroundAssets,
  hasSettingsBgPath,
  clipAsSmartObject,
  onLoadPhotosFolder,
  onLoadBackgroundsFolder,
  onGeneratedSheets,
  onClose,
}) => {
  const [step, setStep] = useState<'setup' | 'preview'>('setup');
  const [sheetCount, setSheetCount] = useState<number>(30);
  const [widthInches, setWidthInches] = useState<number>(36);
  const [heightInches, setHeightInches] = useState<number>(12);
  const [dpi, setDpi] = useState<number>(300);
  const [saveBgToSettings, setSaveBgToSettings] = useState<boolean>(true);
  const [outputDir, setOutputDir] = useState<string>(() => {
    try {
      return localStorage.getItem(OUTPUT_DIR_KEY) || '';
    } catch {
      return '';
    }
  });
  const [outputDirLabel, setOutputDirLabel] = useState<string>('');
  const webDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const [downloadZipInWeb, setDownloadZipInWeb] = useState<boolean>(false);

  const [plans, setPlans] = useState<AutoSheetPlan[]>([]);
  const [draggedChip, setDraggedChip] = useState<DragChipRef | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [genProgress, setGenProgress] = useState<{ done: number; total: number; label: string }>({
    done: 0,
    total: 0,
    label: '',
  });

  const stats = useMemo(() => {
    let big = 0;
    let portrait = 0;
    let landscape = 0;
    for (const p of photos) {
      const t = classifyAutoPhoto(p);
      if (t === 'big') big++;
      else if (t === 'portrait') portrait++;
      else landscape++;
    }
    return { total: photos.length, big, portrait, landscape };
  }, [photos]);

  const localBgAssets = useMemo(
    () => backgroundAssets.filter((a) => a.isLocal),
    [backgroundAssets]
  );
  const effectiveBgPool = localBgAssets.length > 0 ? localBgAssets : backgroundAssets;
  const bgLoadedFromSettings = hasSettingsBgPath && localBgAssets.length > 0;

  const layoutOptions = useMemo(
    () => getAvailableSideLayouts(loadedLayouts),
    [loadedLayouts]
  );

  if (!open) return null;

  const isElectronSave = Boolean(window.rapidElectron?.saveBinary && window.rapidElectron?.openFolderDialog);

  const handlePickOutputFolder = async () => {
    if (window.rapidElectron?.openFolderDialog) {
      const picked = await window.rapidElectron.openFolderDialog({
        title: 'Select Output Folder for PSDs & Jpgs (250 DPI)',
        memoryKey: 'auto-album-output',
        defaultPath: outputDir || undefined,
      });
      if (picked) {
        setOutputDir(picked);
        setOutputDirLabel(picked);
        webDirHandleRef.current = null;
        try {
          localStorage.setItem(OUTPUT_DIR_KEY, picked);
        } catch {
          // ignore
        }
      }
      return;
    }

    // Web preview: prefer File System Access API showDirectoryPicker
    const w = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof w.showDirectoryPicker === 'function') {
      try {
        const handle = await w.showDirectoryPicker({ mode: 'readwrite' });
        webDirHandleRef.current = handle;
        setOutputDirLabel(`${handle.name} (browser folder)`);
        setDownloadZipInWeb(false);
        return;
      } catch {
        // user canceled
        return;
      }
    }

    setDownloadZipInWeb(true);
    setOutputDirLabel('Download as RapidAlbum_Sheets.zip');
  };

  const buildFreshPlan = (): AutoSheetPlan[] => {
    const safeSheets = Math.max(1, Math.min(200, Math.round(sheetCount) || 1));
    return buildSmartAlbumPlan({
      photos,
      sheetCount: safeSheets,
      loadedLayouts,
      backgroundAssets: effectiveBgPool,
    });
  };

  const handleOpenPreview = () => {
    if (photos.length === 0) return;
    setPlans(buildFreshPlan());
    setStep('preview');
  };

  const runGenerate = async (targetPlans: AutoSheetPlan[]) => {
    if (targetPlans.length === 0) return;
    setIsGenerating(true);
    setGenProgress({ done: 0, total: targetPlans.length, label: 'Preparing sheets…' });
    const spec = buildSpecFromSize(widthInches, heightInches, dpi);
    const created: AlbumSheet[] = [];
    const usedIds = new Set<string>();

    const shouldElectronWrite = isElectronSave && Boolean(outputDir.trim());
    const shouldWebHandleWrite = Boolean(webDirHandleRef.current);
    const shouldWebZip = !shouldElectronWrite && !shouldWebHandleWrite && downloadZipInWeb;
    const zip = shouldWebZip ? new JSZip() : null;

    let webJpgsSubdir: FileSystemDirectoryHandle | null = null;
    if (shouldWebHandleWrite && webDirHandleRef.current) {
      try {
        webJpgsSubdir = await webDirHandleRef.current.getDirectoryHandle('Jpgs', { create: true });
      } catch {
        webJpgsSubdir = null;
      }
    }

    try {
      for (let i = 0; i < targetPlans.length; i++) {
        const plan = targetPlans[i];
        const fileBase = `Sheet_${String(plan.sheetNumber).padStart(2, '0')}`;
        setGenProgress({
          done: i,
          total: targetPlans.length,
          label: `Generating ${fileBase} (${i + 1} of ${targetPlans.length})…`,
        });

        const built = await materializeSheetFromPlan(
          plan,
          spec,
          loadedLayouts,
          effectiveBgPool,
          clipAsSmartObject
        );

        // Save PSD + automatic 250 DPI JPG inside Jpgs/ subfolder when output folder/ZIP requested
        if (shouldElectronWrite || shouldWebHandleWrite || zip) {
          setGenProgress({
            done: i,
            total: targetPlans.length,
            label: `Saving ${fileBase}.psd + Jpgs/${fileBase}.jpg (250 DPI)…`,
          });
          const psdBuffer = await buildSheetPsdBuffer(built);
          const jpgBytes = await buildSheetJpgBytes(built, 250, 0.93);

          if (shouldElectronWrite && window.rapidElectron?.saveBinary) {
            const cleanOut = outputDir.trim();
            const psdPath = joinPath(cleanOut, `${fileBase}.psd`);
            const jpgPath = joinPath(cleanOut, 'Jpgs', `${fileBase}.jpg`);
            await window.rapidElectron.saveBinary(psdPath, psdBuffer);
            await window.rapidElectron.saveBinary(jpgPath, jpgBytes);
            built.filePath = psdPath;
            built.savedAt = Date.now();
            built.isDirty = false;
          } else if (shouldWebHandleWrite && webDirHandleRef.current) {
            const psdHandle = await webDirHandleRef.current.getFileHandle(`${fileBase}.psd`, {
              create: true,
            });
            const psdWritable = await psdHandle.createWritable();
            await psdWritable.write(psdBuffer);
            await psdWritable.close();

            if (webJpgsSubdir) {
              const jpgHandle = await webJpgsSubdir.getFileHandle(`${fileBase}.jpg`, {
                create: true,
              });
              const jpgWritable = await jpgHandle.createWritable();
              await jpgWritable.write(new Uint8Array(jpgBytes));
              await jpgWritable.close();
            }
            built.savedAt = Date.now();
            built.isDirty = false;
          } else if (zip) {
            zip.file(`${fileBase}.psd`, psdBuffer);
            zip.file(`Jpgs/${fileBase}.jpg`, jpgBytes);
            built.savedAt = Date.now();
            built.isDirty = false;
          }
        }

        created.push(built);
        for (const p of plan.left.photos) usedIds.add(p.id);
        for (const p of plan.right.photos) usedIds.add(p.id);
        setGenProgress({
          done: i + 1,
          total: targetPlans.length,
          label: `Completed ${i + 1} of ${targetPlans.length}`,
        });
      }

      if (zip) {
        setGenProgress({
          done: targetPlans.length,
          total: targetPlans.length,
          label: 'Packaging RapidAlbum_Sheets.zip…',
        });
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'RapidAlbum_Sheets.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }

      const savedDir = shouldElectronWrite
        ? outputDir.trim()
        : shouldWebHandleWrite && webDirHandleRef.current
        ? webDirHandleRef.current.name
        : zip
        ? 'RapidAlbum_Sheets.zip'
        : null;

      onGeneratedSheets(created, Array.from(usedIds), savedDir);
      setStep('setup');
      onClose();
    } finally {
      setIsGenerating(false);
    }
  };

  const handleGenerateDirect = async () => {
    if (photos.length === 0) return;
    const nextPlan = buildFreshPlan();
    setPlans(nextPlan);
    await runGenerate(nextPlan);
  };

  const handleChangeSideLayout = (
    sheetId: string,
    side: 'left' | 'right',
    optionId: string
  ) => {
    const found: AutoSideLayoutOption | undefined = layoutOptions.find(
      (opt) => opt.id === optionId
    );
    if (!found) return;
    setPlans((prev) =>
      prev.map((sh) => {
        if (sh.id !== sheetId) return sh;
        return {
          ...sh,
          [side]: {
            ...sh[side],
            layout: {
              ...found,
              rounded: found.kind === 'builder' ? Math.random() < 0.55 : undefined,
              stroke: found.kind === 'builder' ? Math.random() < 0.65 : undefined,
            },
          },
        };
      })
    );
  };

  const movePhotoBetweenSides = (
    source: DragChipRef,
    destSheetId: string,
    destSide: 'left' | 'right'
  ) => {
    if (source.sheetId === destSheetId && source.side === destSide) return;
    setPlans((prev) => {
      let movedPhoto: PhotoItem | null = null;
      const without = prev.map((sh) => {
        if (sh.id !== source.sheetId) return sh;
        const found = sh[source.side].photos.find((p) => p.id === source.photoId) || null;
        if (found) movedPhoto = found;
        return {
          ...sh,
          [source.side]: {
            ...sh[source.side],
            photos: sh[source.side].photos.filter((p) => p.id !== source.photoId),
          },
        };
      });
      if (!movedPhoto) return prev;
      return without.map((sh) => {
        if (sh.id !== destSheetId) return sh;
        return {
          ...sh,
          [destSide]: {
            ...sh[destSide],
            photos: [...sh[destSide].photos, movedPhoto!],
          },
        };
      });
    });
  };

  const renderSidePanel = (plan: AutoSheetPlan, side: 'left' | 'right') => {
    const sidePlan = plan[side];
    const targetKey = `${plan.id}:${side}`;
    const isDropTarget = dropTargetKey === targetKey;
    const summary = summarizeSidePhotos(sidePlan.photos);

    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (dropTargetKey !== targetKey) setDropTargetKey(targetKey);
        }}
        onDragLeave={() => {
          if (dropTargetKey === targetKey) setDropTargetKey(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDropTargetKey(null);
          if (draggedChip) {
            movePhotoBetweenSides(draggedChip, plan.id, side);
            setDraggedChip(null);
          }
        }}
        className={`flex-1 min-w-0 rounded-lg border p-2.5 transition-colors ${
          isDropTarget
            ? 'border-[#E5A93C] bg-[#E5A93C]/10'
            : 'border-white/10 bg-[#141418]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-white/8 text-zinc-200">
              {side === 'left' ? 'Left' : 'Right'}
            </span>
            <span className="text-[11px] font-medium text-zinc-300 truncate">
              {summary}
            </span>
          </div>
          <select
            value={sidePlan.layout.id}
            onChange={(e) => handleChangeSideLayout(plan.id, side, e.target.value)}
            className="text-[10.5px] bg-[#1e1e24] border border-white/15 rounded px-2 py-1 text-zinc-200 focus:outline-none focus:border-[#E5A93C] max-w-[205px]"
          >
            <optgroup label="Layout Builder (No 2 / 3)">
              {layoutOptions
                .filter((o) => o.kind === 'builder')
                .map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
            </optgroup>
            {layoutOptions.some((o) => o.kind === 'loaded') && (
              <optgroup label="Loaded Layouts">
                {layoutOptions
                  .filter((o) => o.kind === 'loaded')
                  .map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5 min-h-[48px]">
          {sidePlan.photos.length === 0 ? (
            <span className="text-[10.5px] text-zinc-500 italic self-center px-1">
              Drop photos here
            </span>
          ) : (
            sidePlan.photos.map((photo) => {
              const tag = classifyAutoPhoto(photo);
              const borderClass =
                tag === 'big'
                  ? 'border-red-500/85 bg-red-500/12 text-red-100'
                  : tag === 'portrait'
                  ? 'border-amber-400/80 bg-amber-400/10 text-amber-100'
                  : 'border-white/15 bg-white/5 text-zinc-200';
              return (
                <div
                  key={photo.id}
                  draggable
                  onDragStart={() =>
                    setDraggedChip({ sheetId: plan.id, side, photoId: photo.id })
                  }
                  onDragEnd={() => {
                    setDraggedChip(null);
                    setDropTargetKey(null);
                  }}
                  title={`${photo.name} (${photo.width}×${photo.height}) — Drag to move to another side or sheet`}
                  className={`flex items-center gap-1.5 px-1.5 py-1 rounded border text-[10px] cursor-grab active:cursor-grabbing max-w-[165px] transition-transform hover:scale-[1.02] ${borderClass}`}
                >
                  <img
                    src={photo.thumbnailSrc || photo.src}
                    alt={photo.name}
                    className="w-7 h-7 rounded-sm object-cover shrink-0 bg-black/40"
                    loading="lazy"
                  />
                  <div className="min-w-0 leading-tight">
                    <div className="truncate font-medium">{photo.name}</div>
                    <div className="text-[8.5px] font-mono-tabular opacity-75">
                      {tag === 'big' ? 'BIG/HALF' : tag === 'portrait' ? 'PORTRAIT' : 'LANDSCAPE'}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const displayOutputText =
    outputDirLabel || outputDir || (downloadZipInWeb ? 'RapidAlbum_Sheets.zip' : 'Not set (workspace tabs only)');

  return (
    <div className="fixed inset-0 z-[920] flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4">
      <div
        className={`w-full ${
          step === 'preview' ? 'max-w-6xl h-[88vh]' : 'max-w-xl'
        } rounded-xl bg-[#1b1b20] border border-white/15 shadow-2xl flex flex-col overflow-hidden text-zinc-100`}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#141418] border-b border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E5A93C]/15 border border-[#E5A93C]/40 flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-[#E5A93C]" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold leading-tight">
                {step === 'setup'
                  ? 'Auto Album Sheets'
                  : `Preview Plan — ${plans.length} Sheets`}
              </h2>
              <p className="text-[10.5px] text-zinc-400">
                {step === 'setup'
                  ? 'Smartly distributes photos & auto-saves PSDs + 250 DPI Jpgs subfolder'
                  : 'Drag photo chips between sides/sheets or switch any layout before generating'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isGenerating}
            onClick={onClose}
            className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Generation Progress Overlay */}
        {isGenerating && (
          <div className="px-5 py-3 bg-[#E5A93C]/12 border-b border-[#E5A93C]/30 shrink-0">
            <div className="flex items-center justify-between text-[11.5px] font-medium text-[#E5A93C] mb-1.5">
              <span className="truncate">{genProgress.label || 'Generating album sheets…'}</span>
              <span className="font-mono-tabular shrink-0 ml-2">
                {genProgress.done} / {genProgress.total}
              </span>
            </div>
            <div className="h-2 rounded-full bg-black/40 overflow-hidden">
              <div
                className="h-full bg-[#E5A93C] transition-all duration-150"
                style={{
                  width: `${
                    genProgress.total > 0
                      ? Math.round((genProgress.done / genProgress.total) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Body */}
        {step === 'setup' ? (
          <div className="p-5 space-y-3.5 overflow-y-auto">
            {/* Load Images Folder */}
            <div className="rounded-lg border border-white/10 bg-[#141418] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[12px] font-semibold text-white">Images Folder</div>
                  <div className="text-[10.5px] text-zinc-400 mt-0.5">
                    {photoFolderName ? `Folder: ${photoFolderName}` : 'No folder loaded yet'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onLoadPhotosFolder}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] text-[11.5px] font-semibold transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Load Images Folder
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[10.5px] font-mono-tabular">
                <span className="px-2 py-0.5 rounded bg-white/8 text-zinc-200 flex items-center gap-1">
                  <ImageIcon className="w-3 h-3 text-[#E5A93C]" />
                  Loaded: {stats.total} photos
                </span>
                {stats.big > 0 && (
                  <span className="px-2 py-0.5 rounded border border-red-500/50 bg-red-500/15 text-red-200">
                    {stats.big} Big / Half
                  </span>
                )}
                <span className="px-2 py-0.5 rounded border border-amber-400/45 bg-amber-400/10 text-amber-200">
                  {stats.portrait} Portrait
                </span>
                <span className="px-2 py-0.5 rounded border border-white/15 bg-white/5 text-zinc-300">
                  {stats.landscape} Landscape
                </span>
              </div>
            </div>

            {/* Conditional Backgrounds Folder Input */}
            {bgLoadedFromSettings ? (
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-[11.5px] text-emerald-200">
                <span className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Backgrounds: Loaded from Settings ({localBgAssets.length})
                </span>
                <span className="text-[10px] opacity-80">Random BG per sheet</span>
              </div>
            ) : (
              <div className="rounded-lg border border-white/10 bg-[#141418] p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[12px] font-semibold text-white">
                      Backgrounds Folder
                    </div>
                    <div className="text-[10.5px] text-zinc-400 mt-0.5">
                      {localBgAssets.length > 0
                        ? `${localBgAssets.length} background image(s) loaded`
                        : 'Optional — pick a folder for random sheet backgrounds'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onLoadBackgroundsFolder(saveBgToSettings)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 text-[11.5px] font-medium transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C]" />
                    Load Backgrounds Folder
                  </button>
                </div>
                <label className="mt-2.5 flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveBgToSettings}
                    onChange={(e) => setSaveBgToSettings(e.target.checked)}
                    className="accent-[#E5A93C]"
                  />
                  Also save this Backgrounds path to Settings
                </label>
              </div>
            )}

            {/* Output Save Folder (PSDs + auto Jpgs/ at 250 DPI) */}
            <div className="rounded-lg border border-white/10 bg-[#141418] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-white">
                    Output Save Folder
                  </div>
                  <div
                    className="text-[10.5px] text-zinc-400 mt-0.5 truncate"
                    title={displayOutputText}
                  >
                    {displayOutputText}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePickOutputFolder()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 text-[11.5px] font-medium shrink-0 transition-colors"
                >
                  <FolderOutput className="w-3.5 h-3.5 text-[#E5A93C]" />
                  Choose Folder
                </button>
              </div>
              <p className="text-[10px] text-zinc-400 mt-2">
                Saves <code className="font-mono-tabular text-zinc-200">Sheet_01.psd</code>, … in the selected folder and auto-creates a{' '}
                <code className="font-mono-tabular text-zinc-200">Jpgs\</code> subfolder with{' '}
                <strong className="text-zinc-200">250 DPI</strong> JPGs.
              </p>
              {!isElectronSave && (
                <label className="mt-2 flex items-center gap-2 text-[10.5px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={downloadZipInWeb}
                    onChange={(e) => setDownloadZipInWeb(e.target.checked)}
                    className="accent-[#E5A93C]"
                  />
                  Web fallback: Download all PSDs + 250 DPI Jpgs as ZIP
                </label>
              )}
            </div>

            {/* Number of Sheets & Size / DPI */}
            <div className="grid grid-cols-4 gap-3">
              <label className="col-span-1 block">
                <span className="text-[10.5px] text-zinc-400 block mb-1">Sheets</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={sheetCount}
                  onChange={(e) =>
                    setSheetCount(Math.max(1, Math.min(200, Number(e.target.value) || 1)))
                  }
                  className="w-full px-2.5 py-1.5 text-[12px] font-mono-tabular bg-[#121216] border border-white/15 rounded text-white focus:outline-none focus:border-[#E5A93C]"
                />
              </label>
              <label className="col-span-1 block">
                <span className="text-[10.5px] text-zinc-400 block mb-1">Width (in)</span>
                <input
                  type="number"
                  min={4}
                  max={120}
                  step="0.5"
                  value={widthInches}
                  onChange={(e) => setWidthInches(Math.max(4, Number(e.target.value) || 36))}
                  className="w-full px-2.5 py-1.5 text-[12px] font-mono-tabular bg-[#121216] border border-white/15 rounded text-white focus:outline-none focus:border-[#E5A93C]"
                />
              </label>
              <label className="col-span-1 block">
                <span className="text-[10.5px] text-zinc-400 block mb-1">Height (in)</span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  step="0.5"
                  value={heightInches}
                  onChange={(e) => setHeightInches(Math.max(4, Number(e.target.value) || 12))}
                  className="w-full px-2.5 py-1.5 text-[12px] font-mono-tabular bg-[#121216] border border-white/15 rounded text-white focus:outline-none focus:border-[#E5A93C]"
                />
              </label>
              <label className="col-span-1 block">
                <span className="text-[10.5px] text-zinc-400 block mb-1">DPI</span>
                <input
                  type="number"
                  min={72}
                  max={600}
                  step="10"
                  value={dpi}
                  onChange={(e) =>
                    setDpi(Math.max(72, Math.min(600, Number(e.target.value) || 300)))
                  }
                  className="w-full px-2.5 py-1.5 text-[12px] font-mono-tabular bg-[#121216] border border-white/15 rounded text-white focus:outline-none focus:border-[#E5A93C]"
                />
              </label>
            </div>

            <div className="text-[10.5px] text-zinc-400 bg-white/5 rounded-lg px-3 py-2 border border-white/8">
              Using <strong className="text-zinc-200">Builder presets 1, 4–9</strong> (2 &amp; 3 excluded)
              {loadedLayouts.length > 0 && (
                <>
                  {' '}
                  + <strong className="text-zinc-200">{loadedLayouts.length} Loaded Layouts</strong>
                </>
              )}
              . Avg ~<strong className="text-zinc-200">{(stats.total / Math.max(1, sheetCount)).toFixed(1)}</strong> photos/sheet.
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-4 py-2 bg-[#16161b] border-b border-white/10 flex items-center justify-between gap-3 text-[11px]">
              <span className="text-zinc-400 truncate">
                Output: <strong className="text-zinc-200">{displayOutputText}</strong>
                {(outputDir || webDirHandleRef.current || downloadZipInWeb) && (
                  <span className="ml-2 text-emerald-300">(PSDs + Jpgs\ @ 250 DPI)</span>
                )}
              </span>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void handlePickOutputFolder()}
                className="flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 bg-white/5 hover:bg-white/10 text-zinc-200 shrink-0"
              >
                <FolderOutput className="w-3 h-3 text-[#E5A93C]" />
                Change Folder
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-[#111114]">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-lg border border-white/12 bg-[#1a1a20] p-3"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] font-semibold text-white">
                        {plan.title}
                      </span>
                      <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-white/8 text-zinc-300">
                        {plan.left.photos.length + plan.right.photos.length} Photos
                      </span>
                    </div>
                    <span className="text-[10px] text-zinc-400 truncate max-w-[260px]">
                      BG: {plan.backgroundName || 'Clean White'}
                    </span>
                  </div>
                  <div className="flex flex-col lg:flex-row gap-2.5">
                    {renderSidePanel(plan, 'left')}
                    {renderSidePanel(plan, 'right')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 bg-[#141418] border-t border-white/10 flex items-center justify-between shrink-0">
          {step === 'setup' ? (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={isGenerating}
                className="px-3.5 py-1.5 text-[12px] rounded border border-white/15 text-zinc-300 hover:bg-white/10 disabled:opacity-40"
              >
                Cancel
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={photos.length === 0 || isGenerating}
                  onClick={handleOpenPreview}
                  className="px-4 py-1.5 text-[12px] font-medium rounded border border-[#E5A93C]/50 bg-[#E5A93C]/12 text-[#E5A93C] hover:bg-[#E5A93C]/22 disabled:opacity-40"
                >
                  Preview Plan
                </button>
                <button
                  type="button"
                  disabled={photos.length === 0 || isGenerating}
                  onClick={() => void handleGenerateDirect()}
                  className="px-4 py-1.5 text-[12px] font-semibold rounded bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] disabled:opacity-40"
                >
                  Generate Sheets
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setStep('setup')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] rounded border border-white/15 text-zinc-300 hover:bg-white/10 disabled:opacity-40"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Setup
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => setPlans(buildFreshPlan())}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] rounded border border-white/15 text-zinc-300 hover:bg-white/10 disabled:opacity-40"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Re-Shuffle Plan
                </button>
              </div>
              <button
                type="button"
                disabled={isGenerating || plans.length === 0}
                onClick={() => void runGenerate(plans)}
                className="flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold rounded bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Confirm &amp; Generate All Sheets
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
