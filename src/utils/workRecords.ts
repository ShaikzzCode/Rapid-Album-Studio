import { AlbumSheet } from '../types/album';
import { WorkRecordEntry } from '../types/electron';

const STORAGE_KEY = 'rapid_work_records_json_v1';
const MAX_RECORDS = 5000;

export function formatReadableDateTime(ts: number): { date: string; time: string } {
  const d = new Date(ts);
  const date = d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return { date, time };
}

export function collectUsedImageFilenames(sheet: AlbumSheet): string[] {
  const seen = new Set<string>();
  const add = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    if (/^background$/i.test(clean)) return;
    seen.add(clean);
  };

  for (const layer of sheet.layers) {
    if (layer.clippedPhoto?.photoName) {
      add(layer.clippedPhoto.photoName);
    }
    if (layer.type === 'image' && (layer.sourcePhotoId || layer.imageSrc)) {
      add(layer.name);
    }
  }
  return Array.from(seen);
}

function readLocalBackup(): WorkRecordEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WorkRecordEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalBackup(records: WorkRecordEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records.slice(0, MAX_RECORDS)));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadWorkRecords(): Promise<{
  records: WorkRecordEntry[];
  filePath: string;
}> {
  if (window.rapidElectron?.loadWorkRecords) {
    try {
      const res = await window.rapidElectron.loadWorkRecords();
      if (res && Array.isArray(res.records)) {
        writeLocalBackup(res.records);
        return {
          records: res.records,
          filePath: res.filePath || 'rapid_work_records.json',
        };
      }
    } catch {
      // fall through to local backup
    }
  }
  return {
    records: readLocalBackup(),
    filePath: 'rapid_work_records.json (browser backup)',
  };
}

export async function appendWorkRecord(input: {
  sheet: AlbumSheet;
  loadedFolderName: string | null;
  action: WorkRecordEntry['action'];
  savedSheetName?: string;
  filePath?: string;
}): Promise<WorkRecordEntry> {
  const now = Date.now();
  const { date, time } = formatReadableDateTime(now);
  const rawName = (input.savedSheetName || input.sheet.title || 'Untitled').trim();
  const sheetName = /\.psd$/i.test(rawName) || input.action === 'export-jpg'
    ? rawName
    : `${rawName}.psd`;

  const entry: WorkRecordEntry = {
    id: `rec-${now}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    date,
    time,
    loadedFolderName: (input.loadedFolderName || 'Local / Unset').trim(),
    sheetName,
    filePath: input.filePath || input.sheet.filePath,
    action: input.action,
    usedImages: collectUsedImageFilenames(input.sheet),
  };

  const localNext = [entry, ...readLocalBackup()].slice(0, MAX_RECORDS);
  writeLocalBackup(localNext);

  if (window.rapidElectron?.appendWorkRecord) {
    try {
      await window.rapidElectron.appendWorkRecord(entry);
    } catch {
      // local backup already saved
    }
  }
  return entry;
}

export async function clearAllWorkRecords(): Promise<void> {
  writeLocalBackup([]);
  if (window.rapidElectron?.clearWorkRecords) {
    try {
      await window.rapidElectron.clearWorkRecords();
    } catch {
      // ignore
    }
  }
}

export function exportWorkRecordsJson(records: WorkRecordEntry[]): void {
  const blob = new Blob([JSON.stringify(records, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'rapid_work_records.json';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
