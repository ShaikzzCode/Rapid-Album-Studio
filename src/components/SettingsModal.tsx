import React, { useRef, useState } from 'react';
import { FolderOpen, Minus, Palette, Plus, RotateCcw, Save, Upload, X } from 'lucide-react';
import defaultThemesJson from '../data/themes.json';
import { StudioDefaultPaths, StudioSettings, StudioThemeDef, ThemeColors } from '../types/album';
import { apiPickFolder } from '../utils/fileSystem';

export function applyUiFontSize(px?: number) {
  const safe = Math.max(10, Math.min(18, Math.round(Number(px) || 13)));
  document.documentElement.style.setProperty('--app-font-size', `${safe}px`);
  document.documentElement.style.fontSize = `${safe}px`;
}

export const BUILTIN_THEMES: StudioThemeDef[] = defaultThemesJson as StudioThemeDef[];

export function applyThemeColors(colors: ThemeColors) {
  const root = document.documentElement;
  root.setAttribute('data-theme-active', '1');
  root.style.setProperty('--t-bg', colors.bg);
  root.style.setProperty('--t-panel', colors.panel);
  root.style.setProperty('--t-panel-alt', colors.panelAlt);
  root.style.setProperty('--t-panel-elevated', colors.panelElevated);
  root.style.setProperty('--t-canvas-bg', colors.canvasBg);
  root.style.setProperty('--t-border', colors.border);
  root.style.setProperty('--t-text', colors.text);
  root.style.setProperty('--t-text-muted', colors.textMuted);
  root.style.setProperty('--t-accent', colors.accent);
  root.style.setProperty('--t-dot', colors.dot);
}

export function resolveActiveThemeColors(settings: StudioSettings): ThemeColors {
  if (settings.useCustomColors && settings.customColors) {
    return settings.customColors;
  }
  const all = [...BUILTIN_THEMES, ...(settings.customThemes || [])];
  const found = all.find((t) => t.id === settings.theme) || BUILTIN_THEMES[0];
  return found.colors;
}

interface SettingsModalProps {
  open: boolean;
  settings: StudioSettings;
  onSave: (next: StudioSettings) => void;
  onClose: () => void;
}

const PATH_FIELDS: Array<{ key: keyof StudioDefaultPaths; label: string; placeholder: string }> = [
  { key: 'layouts', label: 'Layouts Folder', placeholder: 'e.g. D:\\AlbumAssets\\Layouts' },
  {
    key: 'psdTemplates',
    label: 'PSD Templates Folder',
    placeholder: 'e.g. D:\\AlbumAssets\\PSD_Templates',
  },
  { key: 'masks', label: 'Assets → Masks', placeholder: 'e.g. D:\\AlbumAssets\\Masks' },
  {
    key: 'backgrounds',
    label: 'Assets → Backgrounds',
    placeholder: 'e.g. D:\\AlbumAssets\\Backgrounds',
  },
  {
    key: 'stickers',
    label: 'Assets → Stickers / Clipart',
    placeholder: 'e.g. D:\\AlbumAssets\\Stickers',
  },
  {
    key: 'overlays',
    label: 'Assets → Overlays',
    placeholder: 'e.g. D:\\AlbumAssets\\Overlays',
  },
  {
    key: 'defaultImages',
    label: 'Default Images Folder',
    placeholder: 'e.g. D:\\Weddings\\SelectedPhotos',
  },
];

const CUSTOM_COLOR_FIELDS: Array<{ key: keyof ThemeColors; label: string }> = [
  { key: 'bg', label: 'App BG' },
  { key: 'panel', label: 'Panels' },
  { key: 'panelAlt', label: 'Header / Alt' },
  { key: 'panelElevated', label: 'Cards / Menus' },
  { key: 'canvasBg', label: 'Canvas Desk' },
  { key: 'accent', label: 'Accent' },
  { key: 'text', label: 'Main Text' },
  { key: 'textMuted', label: 'Muted Text' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<StudioSettings>(settings);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setDraft(settings);
      setJsonError(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const allThemes: StudioThemeDef[] = [...BUILTIN_THEMES, ...(draft.customThemes || [])];
  const activeCustomColors: ThemeColors =
    draft.customColors || resolveActiveThemeColors(draft);

  const updatePath = (key: keyof StudioDefaultPaths, val: string) => {
    setDraft((prev) => ({
      ...prev,
      defaultPaths: {
        ...prev.defaultPaths,
        [key]: val,
      },
    }));
  };

  const handleImportThemeJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
      const imported: StudioThemeDef[] = [];
      for (const item of list) {
        if (item && typeof item === 'object' && 'colors' in item) {
          const obj = item as Partial<StudioThemeDef>;
          const id = String(obj.id || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`);
          const colors = { ...BUILTIN_THEMES[0].colors, ...(obj.colors || {}) };
          imported.push({
            id,
            label: String(obj.label || id),
            desc: String(obj.desc || 'Imported from JSON'),
            colors,
            isCustom: true,
          });
        }
      }
      if (imported.length === 0) {
        setJsonError('JSON must be a theme object or array with a "colors" field.');
        return;
      }
      setJsonError(null);
      const next: StudioSettings = {
        ...draft,
        theme: imported[0].id,
        useCustomColors: false,
        customThemes: [...(draft.customThemes || []), ...imported],
      };
      setDraft(next);
      applyThemeColors(imported[0].colors);
    } catch {
      setJsonError('Invalid JSON theme file.');
    }
  };

  const handleDownloadSampleJson = () => {
    const sample = JSON.stringify(BUILTIN_THEMES[0], null, 2);
    const blob = new Blob([sample], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'custom-theme.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onMouseDown={() => {
        applyThemeColors(resolveActiveThemeColors(settings));
        onClose();
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#18181B] border border-white/15 rounded-lg shadow-2xl overflow-hidden text-zinc-100"
      >
        <div className="flex items-center justify-between px-4 py-3 bg-[#141417] border-b border-white/10">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#E5A93C]" />
            <h2 className="text-sm font-semibold text-white">Studio Settings</h2>
          </div>
          <button
            onClick={() => {
              applyThemeColors(resolveActiveThemeColors(settings));
              onClose();
            }}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-5 max-h-[76vh] overflow-y-auto">
          {/* Interface Preferences */}
          <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-md bg-[#141417] border border-white/10 cursor-pointer hover:border-white/20 transition-colors">
            <div>
              <div className="text-xs font-semibold text-zinc-100">Show Hover Tooltips</div>
              <div className="text-[10px] text-zinc-400">
                Display short Photoshop-style descriptions and shortcuts when hovering over tools and buttons.
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.showTooltips !== false}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, showTooltips: e.target.checked }))
              }
              className="accent-[#E5A93C] w-4 h-4 shrink-0 cursor-pointer"
            />
          </label>

          {/* Global UI Font Size (min 10px, max 18px) */}
          <div className="px-3 py-2.5 rounded-md bg-[#141417] border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-zinc-100">UI Font Size</div>
                <div className="text-[10px] text-zinc-400">
                  Scales menus, panels, modals, and text globally (Min 10px – Max 18px).
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.max(10, (draft.uiFontSize || 13) - 1);
                    setDraft((prev) => ({ ...prev, uiFontSize: next }));
                    applyUiFontSize(next);
                  }}
                  className="w-6 h-6 rounded bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-200 cursor-pointer"
                  title="Decrease font size"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-10 text-center font-mono-tabular text-xs font-semibold text-[#E5A93C]">
                  {Math.max(10, Math.min(18, Math.round(draft.uiFontSize || 13)))}px
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = Math.min(18, (draft.uiFontSize || 13) + 1);
                    setDraft((prev) => ({ ...prev, uiFontSize: next }));
                    applyUiFontSize(next);
                  }}
                  className="w-6 h-6 rounded bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-200 cursor-pointer"
                  title="Increase font size"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
            <input
              type="range"
              min={10}
              max={18}
              step={1}
              value={Math.max(10, Math.min(18, Math.round(draft.uiFontSize || 13)))}
              onChange={(e) => {
                const next = Number(e.target.value);
                setDraft((prev) => ({ ...prev, uiFontSize: next }));
                applyUiFontSize(next);
              }}
              className="studio-slider w-full"
            />
          </div>

          {/* Dynamic JSON Themes */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Palette className="w-3.5 h-3.5 text-[#E5A93C]" />
                <span>App Themes (JSON)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadSampleJson}
                  className="px-2 py-0.5 text-[10px] text-zinc-300 bg-white/8 hover:bg-white/15 rounded"
                >
                  Sample JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-[#E5A93C]/20 text-[#E5A93C] border border-[#E5A93C]/40 hover:bg-[#E5A93C] hover:text-[#0D0D0F] rounded transition-colors"
                >
                  <Upload className="w-3 h-3" /> Load Theme JSON
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportThemeJson(f);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {jsonError && (
              <div className="text-[10.5px] text-rose-400 bg-rose-500/10 border border-rose-500/25 px-2.5 py-1.5 rounded">
                {jsonError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {allThemes.map((t) => {
                const active = !draft.useCustomColors && draft.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, theme: t.id, useCustomColors: false }));
                      applyThemeColors(t.colors);
                    }}
                    className={`flex items-start gap-2.5 p-2 rounded-md border text-left transition-colors ${
                      active
                        ? 'border-[#E5A93C] bg-[#E5A93C]/12'
                        : 'border-white/10 bg-[#141417] hover:bg-white/5'
                    }`}
                  >
                    <div className="flex flex-col gap-0.5 shrink-0 pt-0.5">
                      <span
                        className="w-5 h-2 rounded-[2px] border border-white/20"
                        style={{ backgroundColor: t.colors.bg }}
                      />
                      <span
                        className="w-5 h-2 rounded-[2px] border border-white/20"
                        style={{ backgroundColor: t.colors.panel }}
                      />
                      <span
                        className="w-5 h-1.5 rounded-[2px]"
                        style={{ backgroundColor: t.colors.accent }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-semibold text-white truncate">
                        {t.label}
                        {t.isCustom && (
                          <span className="ml-1 text-[8px] px-1 rounded bg-sky-500/20 text-sky-300">
                            JSON
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-400 leading-snug mt-0.5 truncate">
                        {t.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom User Theme Color Picker */}
          <div className="space-y-2 pt-3 border-t border-white/10">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs font-semibold text-zinc-200">Custom Theme Colors</span>
              <span className="flex items-center gap-1.5 text-[10.5px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={Boolean(draft.useCustomColors)}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    const colors = draft.customColors || resolveActiveThemeColors(draft);
                    setDraft((prev) => ({ ...prev, useCustomColors: enabled, customColors: colors }));
                    if (enabled) applyThemeColors(colors);
                    else {
                      const base = allThemes.find((t) => t.id === draft.theme) || BUILTIN_THEMES[0];
                      applyThemeColors(base.colors);
                    }
                  }}
                  className="accent-[#E5A93C] w-3.5 h-3.5"
                />
                Use custom colors
              </span>
            </label>
            <div className="grid grid-cols-4 gap-2">
              {CUSTOM_COLOR_FIELDS.map((cf) => {
                const hex = activeCustomColors[cf.key];
                return (
                  <label
                    key={cf.key}
                    className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-[#141417] border border-white/10 cursor-pointer"
                  >
                    <span className="text-[10px] text-zinc-300 truncate">{cf.label}</span>
                    <input
                      type="color"
                      value={/^#[0-9a-f]{6}$/i.test(hex) ? hex : '#18181b'}
                      onChange={(e) => {
                        const nextColors: ThemeColors = {
                          ...activeCustomColors,
                          [cf.key]: e.target.value,
                        };
                        setDraft((prev) => ({
                          ...prev,
                          useCustomColors: true,
                          customColors: nextColors,
                        }));
                        applyThemeColors(nextColors);
                      }}
                      className="w-5 h-4 rounded border border-white/20 bg-transparent cursor-pointer shrink-0"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Default Folder Paths */}
          <div className="space-y-2.5 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C]" />
                <span>Default Folder Paths (Auto-Load on Startup)</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    defaultPaths: {
                      layouts: '',
                      psdTemplates: '',
                      masks: '',
                      backgrounds: '',
                      stickers: '',
                      overlays: '',
                      defaultImages: '',
                    },
                  }))
                }
                className="flex items-center gap-1 text-[10px] text-zinc-400 hover:text-white"
              >
                <RotateCcw className="w-3 h-3" /> Clear All
              </button>
            </div>
            <p className="text-[10.5px] text-zinc-400 leading-relaxed">
              Configured local paths load immediately on Save and automatically on every app startup.
            </p>
            <div className="space-y-2">
              {PATH_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1">
                  <span className="text-[10.5px] font-medium text-zinc-300">{f.label}</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={draft.defaultPaths[f.key] || ''}
                      onChange={(e) => updatePath(f.key, e.target.value)}
                      placeholder={f.placeholder}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono-tabular bg-[#111114] border border-white/12 rounded text-white placeholder:text-zinc-600 outline-none focus:border-[#E5A93C]"
                    />
                    <button
                      type="button"
                      title={`Browse ${f.label}`}
                      onClick={async () => {
                        try {
                          const picked = await apiPickFolder(
                            `Select ${f.label}`,
                            `settings-${f.key}`,
                            draft.defaultPaths[f.key] || undefined
                          );
                          if (picked.native && picked.path) {
                            updatePath(f.key, picked.path);
                          }
                        } catch {
                          // ignore cancel
                        }
                      }}
                      className="shrink-0 h-[30px] px-2 rounded bg-white/8 hover:bg-white/15 border border-white/12 text-zinc-200 flex items-center justify-center cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#E5A93C]" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 bg-[#141417] border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              applyThemeColors(resolveActiveThemeColors(settings));
              applyUiFontSize(settings.uiFontSize);
              onClose();
            }}
            className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white rounded bg-white/8 hover:bg-white/14"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#E5A93C] hover:bg-[#f0b951] text-[#0D0D0F] rounded"
          >
            <Save className="w-3.5 h-3.5" />
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
};
