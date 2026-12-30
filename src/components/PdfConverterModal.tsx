import React, { useState } from 'react';
import { readPsd } from 'ag-psd';
import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import {
  CheckCircle2,
  FileImage,
  FileText,
  FolderOpen,
  FolderOutput,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import {
  canvasToJpegWithDpi,
  naturalSortNames,
  readJpegDpi,
  resizeImageBytesToDpi,
} from '../utils/jpegDpi';

interface PdfConverterModalProps {
  open: boolean;
  onClose: () => void;
}

type SourceMode = 'psds' | 'jpgs';

interface ConversionSummary {
  mode: SourceMode;
  totalProcessed: number;
  jpgCount: number;
  resizedCount: number;
  pdfPages: number;
  pdfSizeBytes: number;
  outputDir: string | null;
  pdfFilePath: string | null;
  isWebZip: boolean;
}

function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') ? '\\' : '/';
  const cleanBase = base.replace(/[\\/]+$/, '');
  return [cleanBase, ...parts.map((p) => p.replace(/^[\\/]+|[\\/]+$/g, ''))].join(sep);
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

async function renderPsdBytesToJpg(
  psdBytes: Uint8Array
): Promise<{ jpeg: Uint8Array; dpi: number; width: number; height: number }> {
  const plainCopy = new Uint8Array(psdBytes.byteLength);
  plainCopy.set(psdBytes);
  const psd = readPsd(plainCopy.buffer, {
    skipLayerImageData: false,
    skipCompositeImageData: false,
  });
  const dpiRaw = psd.imageResources?.resolutionInfo?.horizontalResolution;
  const dpi =
    typeof dpiRaw === 'number' && Number.isFinite(dpiRaw) && dpiRaw >= 36 && dpiRaw <= 2400
      ? Math.round(dpiRaw)
      : 300;
  const width = Math.max(1, psd.width || 1200);
  const height = Math.max(1, psd.height || 800);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (psd.canvas) {
    ctx.drawImage(psd.canvas as HTMLCanvasElement, 0, 0, width, height);
  } else if (Array.isArray(psd.children)) {
    // Fallback: composite top-level visible layers if composite canvas was omitted
    const drawLayers = (layers: typeof psd.children) => {
      if (!layers) return;
      for (const layer of layers) {
        if (layer.hidden) continue;
        if (layer.children?.length) {
          drawLayers(layer.children);
        } else if (layer.canvas) {
          ctx.save();
          ctx.globalAlpha = typeof layer.opacity === 'number' ? layer.opacity : 1;
          ctx.drawImage(
            layer.canvas as HTMLCanvasElement,
            layer.left || 0,
            layer.top || 0
          );
          ctx.restore();
        }
      }
    };
    drawLayers(psd.children);
  }

  const jpeg = await canvasToJpegWithDpi(canvas, dpi, 0.94);
  canvas.width = 0;
  canvas.height = 0;
  return { jpeg, dpi, width, height };
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const PdfConverterModal: React.FC<PdfConverterModalProps> = ({ open, onClose }) => {
  const [sourceMode, setSourceMode] = useState<SourceMode>('psds');
  const [selectedFolderPath, setSelectedFolderPath] = useState<string>('');
  const [webFiles, setWebFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<ConversionSummary | null>(null);

  if (!open) return null;

  const isElectron = Boolean(window.rapidElectron?.openFolderDialog && window.rapidElectron?.saveBinary && window.rapidElectron?.listFiles && window.rapidElectron?.readFile);

  const handlePickSourceFolder = async () => {
    setErrorMsg(null);
    setSummary(null);

    if (isElectron && window.rapidElectron?.openFolderDialog) {
      const picked = await window.rapidElectron.openFolderDialog({
        title:
          sourceMode === 'psds'
            ? 'Select PSDs Folder for PDF Conversion'
            : 'Select JPGs Folder for PDF Conversion',
        memoryKey: `pdf-converter-${sourceMode}`,
      });
      if (!picked) return;
      setSelectedFolderPath(picked);
      setWebFiles([]);

      // Auto-detect PSD vs JPG folder cleanly
      if (window.rapidElectron.listFiles) {
        const psds = await window.rapidElectron.listFiles(picked, ['.psd']);
        const jpgs = await window.rapidElectron.listFiles(picked, ['.jpg', '.jpeg']);
        if (psds.length > 0 && jpgs.length === 0) setSourceMode('psds');
        else if (jpgs.length > 0 && psds.length === 0) setSourceMode('jpgs');
      }
      return;
    }

    // Web preview fallback: pick files from a folder via showDirectoryPicker or input
    const w = window as Window & {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
    };
    if (typeof w.showDirectoryPicker === 'function') {
      try {
        const handle = await w.showDirectoryPicker({ mode: 'readwrite' });
        const picked: File[] = [];
        for await (const [, entry] of (handle as unknown as {
          entries: () => AsyncIterable<[string, FileSystemHandle]>;
        }).entries()) {
          if (entry.kind === 'file') {
            const f = await (entry as FileSystemFileHandle).getFile();
            if (/\.(psd|jpe?g)$/i.test(f.name)) picked.push(f);
          }
        }
        picked.sort((a, b) => naturalSortNames(a.name, b.name));
        setSelectedFolderPath(handle.name);
        setWebFiles(picked);
        const hasPsd = picked.some((f) => /\.psd$/i.test(f.name));
        const hasJpg = picked.some((f) => /\.jpe?g$/i.test(f.name));
        if (hasPsd && !hasJpg) setSourceMode('psds');
        else if (hasJpg && !hasPsd) setSourceMode('jpgs');
        return;
      } catch {
        // user canceled
        return;
      }
    }

    // Final fallback file selector
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.psd,.jpg,.jpeg';
    input.onchange = () => {
      const files = Array.from(input.files || []).sort((a, b) => naturalSortNames(a.name, b.name));
      if (files.length === 0) return;
      setSelectedFolderPath(`${files.length} selected file(s)`);
      setWebFiles(files);
      const hasPsd = files.some((f) => /\.psd$/i.test(f.name));
      const hasJpg = files.some((f) => /\.jpe?g$/i.test(f.name));
      if (hasPsd && !hasJpg) setSourceMode('psds');
      else if (hasJpg && !hasPsd) setSourceMode('jpgs');
    };
    input.click();
  };

  const handleRunConversion = async () => {
    setErrorMsg(null);
    setSummary(null);

    if (!selectedFolderPath) {
      setErrorMsg('Please select a source PSDs or JPGs folder first.');
      return;
    }

    setBusy(true);
    setProgressDone(0);
    setProgressTotal(1);

    try {
      const pdfDoc = await PDFDocument.create();
      let jpgCount = 0;
      let resizedCount = 0;
      let pdfPages = 0;

      if (isElectron && window.rapidElectron?.listFiles && window.rapidElectron?.readFile && window.rapidElectron?.saveBinary) {
        const exts = sourceMode === 'psds' ? ['.psd'] : ['.jpg', '.jpeg'];
        const entries = await window.rapidElectron.listFiles(selectedFolderPath, exts);
        if (entries.length === 0) {
          throw new Error(
            sourceMode === 'psds'
              ? 'No .psd files found in the selected folder.'
              : 'No .jpg/.jpeg files found in the selected folder.'
          );
        }

        const jpgsDir =
          sourceMode === 'psds' ? joinPath(selectedFolderPath, 'Jpgs') : selectedFolderPath;
        const resizedDir = joinPath(jpgsDir, 'Resized');
        const pdfPath = joinPath(resizedDir, 'Album_Proof.pdf');

        setProgressTotal(entries.length + 1);

        for (let i = 0; i < entries.length; i++) {
          const item = entries[i];
          const base = stripExt(item.name);
          setProgressText(`Converting ${item.name} (${i + 1} of ${entries.length})…`);
          setProgressDone(i);

          const readRes = await window.rapidElectron.readFile(item.path);
          if (!readRes.ok || !readRes.data) {
            throw new Error(`Could not read "${item.name}": ${readRes.error || 'unknown error'}`);
          }

          let fullJpegBytes: Uint8Array;
          let origDpi = 300;

          if (sourceMode === 'psds') {
            const converted = await renderPsdBytesToJpg(readRes.data);
            fullJpegBytes = converted.jpeg;
            origDpi = converted.dpi;
            const jpgOutPath = joinPath(jpgsDir, `${base}.jpg`);
            const savedFull = await window.rapidElectron.saveBinary(jpgOutPath, fullJpegBytes);
            if (!savedFull.ok) {
              throw new Error(`Failed to save "${base}.jpg": ${savedFull.error || ''}`);
            }
            jpgCount++;
          } else {
            fullJpegBytes = readRes.data;
            origDpi = readJpegDpi(fullJpegBytes, 300);
          }

          // Resize proportionally to 120 DPI inside Resized/ subfolder
          const resized = await resizeImageBytesToDpi(fullJpegBytes, 'image/jpeg', origDpi, 120, 0.84);
          const resizedOutPath = joinPath(resizedDir, `${base}.jpg`);
          const savedResized = await window.rapidElectron.saveBinary(resizedOutPath, resized.jpeg);
          if (!savedResized.ok) {
            throw new Error(`Failed to save resized "${base}.jpg": ${savedResized.error || ''}`);
          }
          resizedCount++;

          // Embed ONLY the 120-DPI Resized image into Album_Proof.pdf
          const embeddedImg = await pdfDoc.embedJpg(resized.jpeg);
          const pageW = (resized.width / 120) * 72; // PDF points (72 pt/in)
          const pageH = (resized.height / 120) * 72;
          const page = pdfDoc.addPage([pageW, pageH]);
          page.drawImage(embeddedImg, { x: 0, y: 0, width: pageW, height: pageH });
          pdfPages++;
        }

        setProgressText('Building multi-page Album_Proof.pdf…');
        setProgressDone(entries.length);
        const pdfBytes = await pdfDoc.save();
        const savedPdf = await window.rapidElectron.saveBinary(pdfPath, pdfBytes);
        if (!savedPdf.ok) {
          throw new Error(`Failed to save Album_Proof.pdf: ${savedPdf.error || ''}`);
        }

        setProgressDone(entries.length + 1);
        setSummary({
          mode: sourceMode,
          totalProcessed: entries.length,
          jpgCount,
          resizedCount,
          pdfPages,
          pdfSizeBytes: pdfBytes.byteLength,
          outputDir: resizedDir,
          pdfFilePath: pdfPath,
          isWebZip: false,
        });
      } else {
        // Web preview fallback: process selected files and download structured ZIP containing Jpgs/, Resized/, and Album_Proof.pdf
        const filtered = webFiles
          .filter((f) =>
            sourceMode === 'psds' ? /\.psd$/i.test(f.name) : /\.jpe?g$/i.test(f.name)
          )
          .sort((a, b) => naturalSortNames(a.name, b.name));

        if (filtered.length === 0) {
          throw new Error(
            sourceMode === 'psds'
              ? 'No .psd files selected.'
              : 'No .jpg/.jpeg files selected.'
          );
        }

        const zip = new JSZip();
        setProgressTotal(filtered.length + 1);

        for (let i = 0; i < filtered.length; i++) {
          const f = filtered[i];
          const base = stripExt(f.name);
          setProgressText(`Converting ${f.name} (${i + 1} of ${filtered.length})…`);
          setProgressDone(i);
          const bytes = new Uint8Array(await f.arrayBuffer());

          let fullJpegBytes: Uint8Array;
          let origDpi = 300;
          if (sourceMode === 'psds') {
            const converted = await renderPsdBytesToJpg(bytes);
            fullJpegBytes = converted.jpeg;
            origDpi = converted.dpi;
            zip.file(`Jpgs/${base}.jpg`, fullJpegBytes);
            jpgCount++;
          } else {
            fullJpegBytes = bytes;
            origDpi = readJpegDpi(bytes, 300);
          }

          const resized = await resizeImageBytesToDpi(fullJpegBytes, 'image/jpeg', origDpi, 120, 0.84);
          const resizedPath =
            sourceMode === 'psds' ? `Jpgs/Resized/${base}.jpg` : `Resized/${base}.jpg`;
          zip.file(resizedPath, resized.jpeg);
          resizedCount++;

          const embeddedImg = await pdfDoc.embedJpg(resized.jpeg);
          const pageW = (resized.width / 120) * 72;
          const pageH = (resized.height / 120) * 72;
          const page = pdfDoc.addPage([pageW, pageH]);
          page.drawImage(embeddedImg, { x: 0, y: 0, width: pageW, height: pageH });
          pdfPages++;
        }

        setProgressText('Building multi-page Album_Proof.pdf…');
        setProgressDone(filtered.length);
        const pdfBytes = await pdfDoc.save();
        const pdfZipPath =
          sourceMode === 'psds' ? 'Jpgs/Resized/Album_Proof.pdf' : 'Resized/Album_Proof.pdf';
        zip.file(pdfZipPath, pdfBytes);

        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Album_Proof_Package.zip';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);

        setProgressDone(filtered.length + 1);
        setSummary({
          mode: sourceMode,
          totalProcessed: filtered.length,
          jpgCount,
          resizedCount,
          pdfPages,
          pdfSizeBytes: pdfBytes.byteLength,
          outputDir: null,
          pdfFilePath: null,
          isWebZip: true,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setProgressText('');
    }
  };

  return (
    <div className="fixed inset-0 z-[940] flex items-center justify-center bg-black/72 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-xl rounded-xl bg-[#1b1b20] border border-white/15 shadow-2xl overflow-hidden text-zinc-100">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#141418] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E5A93C]/15 border border-[#E5A93C]/40 flex items-center justify-center">
              <FileText className="w-4 h-4 text-[#E5A93C]" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold leading-tight">PDF Converter</h2>
              <p className="text-[10.5px] text-zinc-400">
                Batch PSD / JPG → 120 DPI Resized → Multi-Page Album Proof PDF
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Source Type Toggle */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => setSourceMode('psds')}
              className={`p-3 rounded-lg border text-left transition-colors ${
                sourceMode === 'psds'
                  ? 'border-[#E5A93C] bg-[#E5A93C]/12 text-white'
                  : 'border-white/10 bg-[#141418] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-[12px]">
                <Layers className="w-4 h-4 text-[#E5A93C]" />
                PSDs Folder
              </div>
              <p className="text-[10px] mt-1 opacity-80">
                PSDs → <code className="font-mono-tabular">Jpgs\</code> →{' '}
                <code className="font-mono-tabular">Resized\</code> (120 DPI) →{' '}
                <code className="font-mono-tabular">Album_Proof.pdf</code>
              </p>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setSourceMode('jpgs')}
              className={`p-3 rounded-lg border text-left transition-colors ${
                sourceMode === 'jpgs'
                  ? 'border-[#E5A93C] bg-[#E5A93C]/12 text-white'
                  : 'border-white/10 bg-[#141418] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-[12px]">
                <FileImage className="w-4 h-4 text-[#E5A93C]" />
                JPGs Folder
              </div>
              <p className="text-[10px] mt-1 opacity-80">
                JPGs → <code className="font-mono-tabular">Resized\</code> (120 DPI) →{' '}
                <code className="font-mono-tabular">Album_Proof.pdf</code>
              </p>
            </button>
          </div>

          {/* Folder Picker */}
          <div className="rounded-lg border border-white/10 bg-[#141418] p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-white">Source Folder</div>
                <div
                  className="text-[10.5px] text-zinc-400 mt-0.5 truncate"
                  title={selectedFolderPath}
                >
                  {selectedFolderPath || 'No folder selected yet'}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePickSourceFolder()}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-100 text-[11.5px] font-medium shrink-0 disabled:opacity-40"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C]" />
                Browse Folder
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          {busy && (
            <div className="rounded-lg border border-[#E5A93C]/35 bg-[#E5A93C]/10 p-3">
              <div className="flex items-center justify-between text-[11.5px] text-[#E5A93C] mb-1.5">
                <span className="flex items-center gap-2 truncate">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  {progressText || 'Processing…'}
                </span>
                <span className="font-mono-tabular shrink-0">
                  {Math.min(progressDone, progressTotal)} / {progressTotal}
                </span>
              </div>
              <div className="h-2 rounded-full bg-black/40 overflow-hidden">
                <div
                  className="h-full bg-[#E5A93C] transition-all duration-150"
                  style={{
                    width: `${
                      progressTotal > 0
                        ? Math.round((progressDone / progressTotal) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Error Notice */}
          {errorMsg && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/12 px-3.5 py-2.5 text-[11.5px] text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Completion Summary */}
          {summary && (
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-300 font-semibold text-[12.5px]">
                <CheckCircle2 className="w-4 h-4" />
                Conversion Complete!
              </div>
              <div className="text-[11px] text-zinc-200 space-y-1 font-mono-tabular">
                {summary.mode === 'psds' && (
                  <div>Full-DPI JPGs saved: {summary.jpgCount}</div>
                )}
                <div>120-DPI Resized images: {summary.resizedCount}</div>
                <div>
                  Album_Proof.pdf: {summary.pdfPages} pages ({formatSize(summary.pdfSizeBytes)})
                </div>
                {summary.isWebZip && (
                  <div className="text-emerald-200/90 font-sans pt-0.5">
                    Downloaded structured package: <strong>Album_Proof_Package.zip</strong>
                  </div>
                )}
              </div>
              {summary.outputDir && window.rapidElectron?.openPath && (
                <button
                  type="button"
                  onClick={() => void window.rapidElectron?.openPath?.(summary.outputDir!)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-[11.5px] font-semibold transition-colors"
                >
                  <FolderOutput className="w-3.5 h-3.5" />
                  Open Output Folder
                </button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#141418] border-t border-white/10 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-1.5 text-[12px] rounded border border-white/15 text-zinc-300 hover:bg-white/10 disabled:opacity-40"
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy || !selectedFolderPath}
            onClick={() => void handleRunConversion()}
            className="flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-semibold rounded bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            {busy ? 'Converting…' : 'Convert & Create PDF'}
          </button>
        </div>
      </div>
    </div>
  );
};
