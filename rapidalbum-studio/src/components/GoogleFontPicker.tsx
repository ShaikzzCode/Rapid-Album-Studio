import React, { useMemo, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { loadGoogleFont, POPULAR_GOOGLE_FONTS } from '../utils/googleFonts';

interface GoogleFontPickerProps {
  value: string;
  onChange: (fontFamily: string) => void;
}

export const GoogleFontPicker: React.FC<GoogleFontPickerProps> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const unique = Array.from(new Set(POPULAR_GOOGLE_FONTS));
    if (!q) return unique;
    return unique.filter((f) => f.toLowerCase().includes(q));
  }, [query]);

  const applyFont = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    loadGoogleFont(trimmed);
    onChange(trimmed);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-between gap-2 min-w-[165px] max-w-[190px] px-2.5 py-1 text-[11px] bg-[#111114] border border-white/15 rounded text-zinc-100 hover:border-[#E5A93C] transition-colors"
      >
        <span className="truncate" style={{ fontFamily: `"${value}", sans-serif` }}>
          {value || 'Select Font'}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full mt-1 z-50 w-64 bg-[#1c1c21] border border-white/15 rounded-md shadow-2xl overflow-hidden">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (query.trim()) applyFont(query.trim());
              }}
              className="flex items-center gap-1.5 px-2.5 py-2 border-b border-white/10 bg-[#141417]"
            >
              <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any Google Font & Enter…"
                className="flex-1 bg-transparent text-xs text-white outline-none placeholder:text-zinc-500"
              />
            </form>

            <div className="max-h-60 overflow-y-auto py-1">
              {query.trim() &&
                !filtered.some((f) => f.toLowerCase() === query.trim().toLowerCase()) && (
                  <button
                    type="button"
                    onClick={() => applyFont(query.trim())}
                    className="w-full px-3 py-1.5 text-left text-xs text-[#E5A93C] hover:bg-[#E5A93C]/15 border-b border-white/6"
                  >
                    Load Google Font: <strong>“{query.trim()}”</strong>
                  </button>
                )}

              {filtered.map((font) => (
                <button
                  key={font}
                  type="button"
                  onMouseEnter={() => loadGoogleFont(font)}
                  onClick={() => applyFont(font)}
                  className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-white/10 transition-colors ${
                    font === value ? 'bg-[#E5A93C]/18 text-[#E5A93C]' : 'text-zinc-200'
                  }`}
                >
                  <span style={{ fontFamily: `"${font}", sans-serif` }}>{font}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
