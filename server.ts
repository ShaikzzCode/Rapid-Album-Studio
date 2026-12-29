import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import express, { Request, Response } from 'express';
import { readPsd } from 'ag-psd';

const execFileAsync = promisify(execFile);

const IMAGE_EXT = /\.(jpe?g|png|webp|avif)$/i;
const PSD_EXT = /\.psd$/i;
const ASSET_EXT = /\.(png|jpe?g|webp|svg)$/i;

/**
 * Fast binary header dimension reader (JPEG + EXIF Orientation / PNG / WebP)
 */
function readImageDimensionsFast(filePath: string): { width: number; height: number } {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(131072);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    if (bytesRead < 24) return { width: 1200, height: 800 };

    // PNG
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20),
      };
    }

    // JPEG (SOF0/SOF1/SOF2 + APP1 EXIF Orientation)
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let width = 0;
      let height = 0;
      let orientation = 1;
      let offset = 2;
      while (offset + 4 < bytesRead) {
        if (buf[offset] !== 0xff) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xd8 || marker === 0xd9) {
          offset += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;

        if (marker === 0xe1 && offset + 14 < bytesRead && buf.toString('ascii', offset + 4, offset + 10) === 'Exif\0\0') {
          const tiffStart = offset + 10;
          const littleEndian = buf.toString('ascii', tiffStart, tiffStart + 2) === 'II';
          const readU16 = (pos: number) =>
            littleEndian ? buf.readUInt16LE(pos) : buf.readUInt16BE(pos);
          const readU32 = (pos: number) =>
            littleEndian ? buf.readUInt32LE(pos) : buf.readUInt32BE(pos);
          if (tiffStart + 8 <= bytesRead) {
            const ifdOffset = readU32(tiffStart + 4);
            const ifdStart = tiffStart + ifdOffset;
            if (ifdStart + 2 <= bytesRead) {
              const numEntries = readU16(ifdStart);
              for (let i = 0; i < numEntries; i++) {
                const entry = ifdStart + 2 + i * 12;
                if (entry + 12 > bytesRead) break;
                const tag = readU16(entry);
                if (tag === 0x0112) {
                  orientation = readU16(entry + 8);
                  break;
                }
              }
            }
          }
        }

        if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && offset + 9 < bytesRead) {
          height = buf.readUInt16BE(offset + 5);
          width = buf.readUInt16BE(offset + 7);
          break;
        }
        offset += 2 + segLen;
      }
      if (width > 0 && height > 0) {
        if (orientation >= 5 && orientation <= 8) {
          return { width: height, height: width };
        }
        return { width, height };
      }
    }

    // WebP
    if (
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
    ) {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && bytesRead >= 30) {
        const width = 1 + buf.readUIntLE(24, 3);
        const height = 1 + buf.readUIntLE(27, 3);
        return { width, height };
      }
      if (chunk === 'VP8L' && bytesRead >= 25) {
        const bits = buf.readUInt32LE(21);
        return {
          width: (bits & 0x3fff) + 1,
          height: ((bits >> 14) & 0x3fff) + 1,
        };
      }
    }
  } catch {
    // Fallback
  }
  return { width: 1200, height: 800 };
}

function safeJoin(dir: string, file: string): string | null {
  const resolvedDir = path.resolve(dir);
  const resolvedTarget = path.resolve(resolvedDir, path.basename(file));
  if (!resolvedTarget.startsWith(resolvedDir + path.sep) && resolvedTarget !== resolvedDir) {
    return null;
  }
  return resolvedTarget;
}

function walkPsdLayers(layers: unknown[] | undefined, cb: (layer: Record<string, unknown>) => void) {
  if (!Array.isArray(layers)) return;
  for (const raw of layers) {
    const layer = raw as Record<string, unknown>;
    cb(layer);
    if (Array.isArray(layer.children) && layer.children.length > 0) {
      walkPsdLayers(layer.children, cb);
    }
  }
}

async function createApp() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.post('/api/fs/pick-folder', async (req: Request, res: Response) => {
    const title = String(req.body?.title || 'Select Folder');
    const platform = os.platform();
    try {
      let chosen = '';
      if (platform === 'win32') {
        const ps = `
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.FolderBrowserDialog
$f.Description = "${title.replace(/"/g, "'")}"
$f.UseDescriptionForTitle = $true
$f.ShowNewFolderButton = $true
if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }
`;
        const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-STA', '-Command', ps], {
          timeout: 120000,
        });
        chosen = stdout.trim();
      } else if (platform === 'darwin') {
        const { stdout } = await execFileAsync(
          'osascript',
          ['-e', `POSIX path of (choose folder with prompt "${title.replace(/"/g, '\\"')}")`],
          { timeout: 120000 }
        );
        chosen = stdout.trim();
      } else {
        try {
          const { stdout } = await execFileAsync(
            'zenity',
            ['--file-selection', '--directory', `--title=${title}`],
            { timeout: 120000 }
          );
          chosen = stdout.trim();
        } catch {
          const { stdout } = await execFileAsync(
            'kdialog',
            ['--getexistingdirectory', os.homedir()],
            { timeout: 120000 }
          );
          chosen = stdout.trim();
        }
      }
      res.json({ ok: true, path: chosen || null, native: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.json({ ok: false, path: null, native: false, reason: msg });
    }
  });

  app.post('/api/fs/list-dirs', (req: Request, res: Response) => {
    try {
      const requested = req.body?.path ? String(req.body.path) : os.homedir();
      const target = path.resolve(requested);
      if (!fs.existsSync(target)) {
        res.status(404).json({ error: 'Directory not found' });
        return;
      }
      const entries = fs.readdirSync(target, { withFileTypes: true });
      const dirs = entries
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => ({ name: e.name, path: path.join(target, e.name) }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      const imageCount = entries.filter((e) => e.isFile() && IMAGE_EXT.test(e.name)).length;
      const psdCount = entries.filter((e) => e.isFile() && PSD_EXT.test(e.name)).length;

      res.json({
        current: target,
        parent: path.dirname(target) !== target ? path.dirname(target) : null,
        dirs,
        imageCount,
        psdCount,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/fs/scan-images', (req: Request, res: Response) => {
    try {
      const dir = String(req.body?.dir || '');
      if (!dir || !fs.existsSync(dir)) {
        res.status(404).json({ error: 'Photos folder not found' });
        return;
      }
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const items = [];
      for (const entry of entries) {
        if (!entry.isFile() || !IMAGE_EXT.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const stat = fs.statSync(full);
        const dims = readImageDimensionsFast(full);
        items.push({
          name: entry.name,
          size: stat.size,
          lastModified: Math.round(stat.mtimeMs),
          width: dims.width,
          height: dims.height,
          isPortrait: dims.height > dims.width,
          isHighlight: /big|highlight|half/i.test(entry.name),
          url: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(entry.name)}&m=${Math.round(stat.mtimeMs)}`,
        });
      }
      items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      res.json({ dir, name: path.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/fs/scan-psds', (req: Request, res: Response) => {
    try {
      const dir = String(req.body?.dir || '');
      if (!dir || !fs.existsSync(dir)) {
        res.status(404).json({ error: 'PSD folder not found' });
        return;
      }
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const items = [];
      for (const entry of entries) {
        if (!entry.isFile() || !PSD_EXT.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const stat = fs.statSync(full);
        try {
          const buf = fs.readFileSync(full);
          const psd = readPsd(buf, {
            skipLayerImageData: true,
            skipCompositeImageData: true,
            skipThumbnail: true,
          });
          const psdW = psd.width || 1800;
          const psdH = psd.height || 600;
          let portraitCount = 0;
          let landscapeCount = 0;
          const slots: Array<{
            id: string;
            name: string;
            orientation: 'portrait' | 'landscape';
            x: number;
            y: number;
            width: number;
            height: number;
            area: number;
          }> = [];

          walkPsdLayers(psd.children, (layer) => {
            const lname = String(layer.name || '');
            const isV = /RAPID_CLIP_BOX_V/i.test(lname);
            const isH = !isV && /RAPID_CLIP_BOX(?!_V)/i.test(lname);
            if (!isV && !isH) return;
            const left = Number(layer.left ?? 0);
            const top = Number(layer.top ?? 0);
            const right = Number(layer.right ?? left + 300);
            const bottom = Number(layer.bottom ?? top + 300);
            const width = Math.max(10, right - left);
            const height = Math.max(10, bottom - top);
            const kind = isV || height > width * 1.05 ? 'portrait' : 'landscape';
            if (kind === 'portrait') portraitCount++;
            else landscapeCount++;
            slots.push({
              id: `slot-${slots.length}`,
              name: lname,
              orientation: kind,
              x: (left / psdW) * 1800,
              y: (top / psdH) * 600,
              width: (width / psdW) * 1800,
              height: (height / psdH) * 600,
              area: width * height,
            });
          });

          let thumbnailBase64: string | undefined;
          try {
            const headerLen = 26;
            if (buf.length > headerLen + 8 && buf.toString('ascii', 0, 4) === '8BPS') {
              const colorModeLen = buf.readUInt32BE(headerLen);
              let off = headerLen + 4 + colorModeLen;
              const imgResLen = buf.readUInt32BE(off);
              const resEnd = Math.min(buf.length, off + 4 + imgResLen);
              off += 4;
              while (off + 12 <= resEnd) {
                const sig = buf.toString('ascii', off, off + 4);
                if (sig !== '8BIM') break;
                const resId = buf.readUInt16BE(off + 4);
                const nameLen = buf[off + 6];
                const paddedName = nameLen + 1 + ((nameLen + 1) % 2);
                const sizeOff = off + 6 + paddedName;
                if (sizeOff + 4 > resEnd) break;
                const dataSize = buf.readUInt32BE(sizeOff);
                const dataOff = sizeOff + 4;
                if (resId === 1036 && dataSize > 28 && dataOff + dataSize <= resEnd) {
                  const fmt = buf.readUInt32BE(dataOff);
                  if (fmt === 1) {
                    const jpg = buf.subarray(dataOff + 28, dataOff + dataSize);
                    thumbnailBase64 = `data:image/jpeg;base64,${jpg.toString('base64')}`;
                  }
                  break;
                }
                off = dataOff + dataSize + (dataSize % 2);
              }
            }
          } catch {
            thumbnailBase64 = undefined;
          }

          items.push({
            id: `srv-psd-${entry.name}-${Math.round(stat.mtimeMs)}`,
            name: entry.name,
            portraitCount,
            landscapeCount,
            totalSlots: slots.length,
            width: psdW,
            height: psdH,
            slots,
            thumbnailUrl: thumbnailBase64,
            dir,
            fileUrl: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(entry.name)}&m=${Math.round(stat.mtimeMs)}`,
          });
        } catch (parseErr) {
          console.warn('PSD index skipped:', entry.name, parseErr);
        }
      }
      items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      res.json({ dir, name: path.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/fs/scan-assets', (req: Request, res: Response) => {
    try {
      const dir = String(req.body?.dir || '');
      if (!dir || !fs.existsSync(dir)) {
        res.status(404).json({ error: 'Assets folder not found' });
        return;
      }
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const items = entries
        .filter((e) => e.isFile() && ASSET_EXT.test(e.name))
        .map((e) => {
          const stat = fs.statSync(path.join(dir, e.name));
          return {
            name: e.name,
            url: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(e.name)}&m=${Math.round(stat.mtimeMs)}`,
          };
        });
      res.json({ dir, name: path.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/fs/file', (req: Request, res: Response) => {
    const dir = String(req.query.dir || '');
    const name = String(req.query.name || '');
    const target = safeJoin(dir, name);
    if (!target || !fs.existsSync(target)) {
      res.status(404).end('File not found');
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.sendFile(target);
  });

  app.post('/api/fs/move-files', (req: Request, res: Response) => {
    try {
      const dir = String(req.body?.dir || '');
      const subfolder = String(req.body?.subfolder || '').trim();
      const filenames: string[] = Array.isArray(req.body?.filenames) ? req.body.filenames : [];

      if (!dir || !fs.existsSync(dir) || !subfolder || /[/\\]/.test(subfolder)) {
        res.status(400).json({ error: 'Invalid folder or subfolder name' });
        return;
      }

      const destDir = path.join(path.resolve(dir), subfolder);
      fs.mkdirSync(destDir, { recursive: true });

      const moved: string[] = [];
      const errors: string[] = [];

      for (const name of filenames) {
        const src = safeJoin(dir, name);
        const dest = path.join(destDir, path.basename(name));
        if (!src || !fs.existsSync(src)) {
          errors.push(`${name}: not found`);
          continue;
        }
        try {
          fs.renameSync(src, dest);
          moved.push(name);
        } catch {
          try {
            fs.copyFileSync(src, dest);
            fs.unlinkSync(src);
            moved.push(name);
          } catch (copyErr) {
            errors.push(`${name}: ${copyErr instanceof Error ? copyErr.message : String(copyErr)}`);
          }
        }
      }
      res.json({ moved, errors });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post(
    '/api/fs/save-psd',
    express.raw({ type: 'application/octet-stream', limit: '500mb' }),
    (req: Request, res: Response) => {
      try {
        const dir = String(req.headers['x-export-dir'] || '').trim();
        const rawName = String(req.headers['x-export-name'] || 'spread').trim();
        if (!dir) {
          res.status(400).json({ error: 'Export folder path is required' });
          return;
        }
        const resolvedDir = path.resolve(dir);
        fs.mkdirSync(resolvedDir, { recursive: true });
        const cleanBase = path.basename(rawName).replace(/(\.psd)+$/i, '').trim() || 'spread';
        const finalName = `${cleanBase}.psd`;
        const fullPath = path.join(resolvedDir, finalName);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: 'Empty PSD data received' });
          return;
        }
        fs.writeFileSync(fullPath, req.body);
        res.json({ ok: true, path: fullPath, filename: finalName, bytes: req.body.length });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );

  app.post(
    '/api/remove-bg',
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'], limit: '80mb' }),
    async (req: Request, res: Response) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ ok: false, reason: 'empty_image' });
        return;
      }
      const scriptPath = path.resolve(process.cwd(), 'scripts', 'remove_bg.py');
      if (!fs.existsSync(scriptPath)) {
        res.json({ ok: false, reason: 'script_missing' });
        return;
      }
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rapidalbum-bg-'));
      const inPath = path.join(tmpDir, 'input.png');
      const outPath = path.join(tmpDir, 'mask.png');
      const rawModel = String(req.query.model || 'birefnet-general');
      const safeModel = /^[a-z0-9_-]{3,40}$/i.test(rawModel) ? rawModel : 'birefnet-general';
      try {
        fs.writeFileSync(inPath, req.body);
        const pyBin = os.platform() === 'win32' ? 'python' : 'python3';
        const { stdout } = await execFileAsync(pyBin, [scriptPath, inPath, outPath, safeModel], {
          timeout: 120000,
          maxBuffer: 10 * 1024 * 1024,
        });
        if (!fs.existsSync(outPath)) {
          res.json({ ok: false, reason: 'mask_not_created' });
          return;
        }
        const maskBuf = fs.readFileSync(outPath);
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('X-Rembg-Engine', stdout.trim() || safeModel);
        res.send(maskBuf);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.json({
          ok: false,
          reason: msg.includes('rembg_not_installed') ? 'rembg_not_installed' : 'rembg_unavailable',
          detail: msg.slice(0, 300),
        });
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup failure
        }
      }
    }
  );

  if (isProd) {
    // Installed .exe aur local dist dono ke liye sahi path
    const baseDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
    const distPath = fs.existsSync(path.resolve(baseDir, '../dist'))
      ? path.resolve(baseDir, '../dist')
      : path.resolve(process.cwd(), 'dist');

    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RapidAlbum Studio server running on http://0.0.0.0:${PORT}`);
  });
}

createApp();
