var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server.ts
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
var import_node_os = __toESM(require("node:os"), 1);
var import_node_child_process = require("node:child_process");
var import_node_util = require("node:util");
var import_express = __toESM(require("express"), 1);
var import_ag_psd = require("ag-psd");
var execFileAsync = (0, import_node_util.promisify)(import_node_child_process.execFile);
var IMAGE_EXT = /\.(jpe?g|png|webp|avif)$/i;
var PSD_EXT = /\.psd$/i;
var ASSET_EXT = /\.(png|jpe?g|webp|svg)$/i;
function readImageDimensionsFast(filePath) {
  try {
    const fd = import_node_fs.default.openSync(filePath, "r");
    const buf = Buffer.alloc(131072);
    const bytesRead = import_node_fs.default.readSync(fd, buf, 0, buf.length, 0);
    import_node_fs.default.closeSync(fd);
    if (bytesRead < 24) return { width: 1200, height: 800 };
    if (buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) {
      return {
        width: buf.readUInt32BE(16),
        height: buf.readUInt32BE(20)
      };
    }
    if (buf[0] === 255 && buf[1] === 216) {
      let width = 0;
      let height = 0;
      let orientation = 1;
      let offset = 2;
      while (offset + 4 < bytesRead) {
        if (buf[offset] !== 255) {
          offset++;
          continue;
        }
        const marker = buf[offset + 1];
        if (marker === 216 || marker === 217) {
          offset += 2;
          continue;
        }
        const segLen = buf.readUInt16BE(offset + 2);
        if (segLen < 2) break;
        if (marker === 225 && offset + 14 < bytesRead && buf.toString("ascii", offset + 4, offset + 10) === "Exif\0\0") {
          const tiffStart = offset + 10;
          const littleEndian = buf.toString("ascii", tiffStart, tiffStart + 2) === "II";
          const readU16 = (pos) => littleEndian ? buf.readUInt16LE(pos) : buf.readUInt16BE(pos);
          const readU32 = (pos) => littleEndian ? buf.readUInt32LE(pos) : buf.readUInt32BE(pos);
          if (tiffStart + 8 <= bytesRead) {
            const ifdOffset = readU32(tiffStart + 4);
            const ifdStart = tiffStart + ifdOffset;
            if (ifdStart + 2 <= bytesRead) {
              const numEntries = readU16(ifdStart);
              for (let i = 0; i < numEntries; i++) {
                const entry = ifdStart + 2 + i * 12;
                if (entry + 12 > bytesRead) break;
                const tag = readU16(entry);
                if (tag === 274) {
                  orientation = readU16(entry + 8);
                  break;
                }
              }
            }
          }
        }
        if ((marker === 192 || marker === 193 || marker === 194) && offset + 9 < bytesRead) {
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
    if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8X" && bytesRead >= 30) {
        const width = 1 + buf.readUIntLE(24, 3);
        const height = 1 + buf.readUIntLE(27, 3);
        return { width, height };
      }
      if (chunk === "VP8L" && bytesRead >= 25) {
        const bits = buf.readUInt32LE(21);
        return {
          width: (bits & 16383) + 1,
          height: (bits >> 14 & 16383) + 1
        };
      }
    }
  } catch {
  }
  return { width: 1200, height: 800 };
}
function safeJoin(dir, file) {
  const resolvedDir = import_node_path.default.resolve(dir);
  const resolvedTarget = import_node_path.default.resolve(resolvedDir, import_node_path.default.basename(file));
  if (!resolvedTarget.startsWith(resolvedDir + import_node_path.default.sep) && resolvedTarget !== resolvedDir) {
    return null;
  }
  return resolvedTarget;
}
function walkPsdLayers(layers, cb) {
  if (!Array.isArray(layers)) return;
  for (const raw of layers) {
    const layer = raw;
    cb(layer);
    if (Array.isArray(layer.children) && layer.children.length > 0) {
      walkPsdLayers(layer.children, cb);
    }
  }
}
async function createApp() {
  const PORT = Number(process.env.PORT) || 3e3;
  const isProd = process.env.NODE_ENV === "production";
  const app = (0, import_express.default)();
  app.use(import_express.default.json({ limit: "10mb" }));
  app.post("/api/fs/pick-folder", async (req, res) => {
    const title = String(req.body?.title || "Select Folder");
    const platform = import_node_os.default.platform();
    try {
      let chosen = "";
      if (platform === "win32") {
        const ps = `
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.FolderBrowserDialog
$f.Description = "${title.replace(/"/g, "'")}"
$f.UseDescriptionForTitle = $true
$f.ShowNewFolderButton = $true
if ($f.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }
`;
        const { stdout } = await execFileAsync("powershell", ["-NoProfile", "-STA", "-Command", ps], {
          timeout: 12e4
        });
        chosen = stdout.trim();
      } else if (platform === "darwin") {
        const { stdout } = await execFileAsync(
          "osascript",
          ["-e", `POSIX path of (choose folder with prompt "${title.replace(/"/g, '\\"')}")`],
          { timeout: 12e4 }
        );
        chosen = stdout.trim();
      } else {
        try {
          const { stdout } = await execFileAsync(
            "zenity",
            ["--file-selection", "--directory", `--title=${title}`],
            { timeout: 12e4 }
          );
          chosen = stdout.trim();
        } catch {
          const { stdout } = await execFileAsync(
            "kdialog",
            ["--getexistingdirectory", import_node_os.default.homedir()],
            { timeout: 12e4 }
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
  app.post("/api/fs/list-dirs", (req, res) => {
    try {
      const requested = req.body?.path ? String(req.body.path) : import_node_os.default.homedir();
      const target = import_node_path.default.resolve(requested);
      if (!import_node_fs.default.existsSync(target)) {
        res.status(404).json({ error: "Directory not found" });
        return;
      }
      const entries = import_node_fs.default.readdirSync(target, { withFileTypes: true });
      const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => ({ name: e.name, path: import_node_path.default.join(target, e.name) })).sort((a, b) => a.name.localeCompare(b.name, void 0, { numeric: true }));
      const imageCount = entries.filter((e) => e.isFile() && IMAGE_EXT.test(e.name)).length;
      const psdCount = entries.filter((e) => e.isFile() && PSD_EXT.test(e.name)).length;
      res.json({
        current: target,
        parent: import_node_path.default.dirname(target) !== target ? import_node_path.default.dirname(target) : null,
        dirs,
        imageCount,
        psdCount
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.post("/api/fs/scan-images", (req, res) => {
    try {
      const dir = String(req.body?.dir || "");
      if (!dir || !import_node_fs.default.existsSync(dir)) {
        res.status(404).json({ error: "Photos folder not found" });
        return;
      }
      const entries = import_node_fs.default.readdirSync(dir, { withFileTypes: true });
      const items = [];
      for (const entry of entries) {
        if (!entry.isFile() || !IMAGE_EXT.test(entry.name)) continue;
        const full = import_node_path.default.join(dir, entry.name);
        const stat = import_node_fs.default.statSync(full);
        const dims = readImageDimensionsFast(full);
        items.push({
          name: entry.name,
          size: stat.size,
          lastModified: Math.round(stat.mtimeMs),
          width: dims.width,
          height: dims.height,
          isPortrait: dims.height > dims.width,
          isHighlight: /big|highlight|half/i.test(entry.name),
          url: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(entry.name)}&m=${Math.round(stat.mtimeMs)}`
        });
      }
      items.sort((a, b) => a.name.localeCompare(b.name, void 0, { numeric: true }));
      res.json({ dir, name: import_node_path.default.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.post("/api/fs/scan-psds", (req, res) => {
    try {
      const dir = String(req.body?.dir || "");
      if (!dir || !import_node_fs.default.existsSync(dir)) {
        res.status(404).json({ error: "PSD folder not found" });
        return;
      }
      const entries = import_node_fs.default.readdirSync(dir, { withFileTypes: true });
      const items = [];
      for (const entry of entries) {
        if (!entry.isFile() || !PSD_EXT.test(entry.name)) continue;
        const full = import_node_path.default.join(dir, entry.name);
        const stat = import_node_fs.default.statSync(full);
        try {
          const buf = import_node_fs.default.readFileSync(full);
          const psd = (0, import_ag_psd.readPsd)(buf, {
            skipLayerImageData: true,
            skipCompositeImageData: true,
            skipThumbnail: true
          });
          const psdW = psd.width || 1800;
          const psdH = psd.height || 600;
          let portraitCount = 0;
          let landscapeCount = 0;
          const slots = [];
          walkPsdLayers(psd.children, (layer) => {
            const lname = String(layer.name || "");
            const isV = /RAPID_CLIP_BOX_V/i.test(lname);
            const isH = !isV && /RAPID_CLIP_BOX(?!_V)/i.test(lname);
            if (!isV && !isH) return;
            const left = Number(layer.left ?? 0);
            const top = Number(layer.top ?? 0);
            const right = Number(layer.right ?? left + 300);
            const bottom = Number(layer.bottom ?? top + 300);
            const width = Math.max(10, right - left);
            const height = Math.max(10, bottom - top);
            const kind = isV || height > width * 1.05 ? "portrait" : "landscape";
            if (kind === "portrait") portraitCount++;
            else landscapeCount++;
            slots.push({
              id: `slot-${slots.length}`,
              name: lname,
              orientation: kind,
              x: left / psdW * 1800,
              y: top / psdH * 600,
              width: width / psdW * 1800,
              height: height / psdH * 600,
              area: width * height
            });
          });
          let thumbnailBase64;
          try {
            const headerLen = 26;
            if (buf.length > headerLen + 8 && buf.toString("ascii", 0, 4) === "8BPS") {
              const colorModeLen = buf.readUInt32BE(headerLen);
              let off = headerLen + 4 + colorModeLen;
              const imgResLen = buf.readUInt32BE(off);
              const resEnd = Math.min(buf.length, off + 4 + imgResLen);
              off += 4;
              while (off + 12 <= resEnd) {
                const sig = buf.toString("ascii", off, off + 4);
                if (sig !== "8BIM") break;
                const resId = buf.readUInt16BE(off + 4);
                const nameLen = buf[off + 6];
                const paddedName = nameLen + 1 + (nameLen + 1) % 2;
                const sizeOff = off + 6 + paddedName;
                if (sizeOff + 4 > resEnd) break;
                const dataSize = buf.readUInt32BE(sizeOff);
                const dataOff = sizeOff + 4;
                if (resId === 1036 && dataSize > 28 && dataOff + dataSize <= resEnd) {
                  const fmt = buf.readUInt32BE(dataOff);
                  if (fmt === 1) {
                    const jpg = buf.subarray(dataOff + 28, dataOff + dataSize);
                    thumbnailBase64 = `data:image/jpeg;base64,${jpg.toString("base64")}`;
                  }
                  break;
                }
                off = dataOff + dataSize + dataSize % 2;
              }
            }
          } catch {
            thumbnailBase64 = void 0;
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
            fileUrl: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(entry.name)}&m=${Math.round(stat.mtimeMs)}`
          });
        } catch (parseErr) {
          console.warn("PSD index skipped:", entry.name, parseErr);
        }
      }
      items.sort((a, b) => a.name.localeCompare(b.name, void 0, { numeric: true }));
      res.json({ dir, name: import_node_path.default.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.post("/api/fs/scan-assets", (req, res) => {
    try {
      const dir = String(req.body?.dir || "");
      if (!dir || !import_node_fs.default.existsSync(dir)) {
        res.status(404).json({ error: "Assets folder not found" });
        return;
      }
      const entries = import_node_fs.default.readdirSync(dir, { withFileTypes: true });
      const items = entries.filter((e) => e.isFile() && ASSET_EXT.test(e.name)).map((e) => {
        const stat = import_node_fs.default.statSync(import_node_path.default.join(dir, e.name));
        return {
          name: e.name,
          url: `/api/fs/file?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(e.name)}&m=${Math.round(stat.mtimeMs)}`
        };
      });
      res.json({ dir, name: import_node_path.default.basename(dir), items });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
  app.get("/api/fs/file", (req, res) => {
    const dir = String(req.query.dir || "");
    const name = String(req.query.name || "");
    const target = safeJoin(dir, name);
    if (!target || !import_node_fs.default.existsSync(target)) {
      res.status(404).end("File not found");
      return;
    }
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.sendFile(target);
  });
  app.post("/api/fs/move-files", (req, res) => {
    try {
      const dir = String(req.body?.dir || "");
      const subfolder = String(req.body?.subfolder || "").trim();
      const filenames = Array.isArray(req.body?.filenames) ? req.body.filenames : [];
      if (!dir || !import_node_fs.default.existsSync(dir) || !subfolder || /[/\\]/.test(subfolder)) {
        res.status(400).json({ error: "Invalid folder or subfolder name" });
        return;
      }
      const destDir = import_node_path.default.join(import_node_path.default.resolve(dir), subfolder);
      import_node_fs.default.mkdirSync(destDir, { recursive: true });
      const moved = [];
      const errors = [];
      for (const name of filenames) {
        const src = safeJoin(dir, name);
        const dest = import_node_path.default.join(destDir, import_node_path.default.basename(name));
        if (!src || !import_node_fs.default.existsSync(src)) {
          errors.push(`${name}: not found`);
          continue;
        }
        try {
          import_node_fs.default.renameSync(src, dest);
          moved.push(name);
        } catch {
          try {
            import_node_fs.default.copyFileSync(src, dest);
            import_node_fs.default.unlinkSync(src);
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
    "/api/fs/save-psd",
    import_express.default.raw({ type: "application/octet-stream", limit: "500mb" }),
    (req, res) => {
      try {
        const dir = String(req.headers["x-export-dir"] || "").trim();
        const rawName = String(req.headers["x-export-name"] || "spread").trim();
        if (!dir) {
          res.status(400).json({ error: "Export folder path is required" });
          return;
        }
        const resolvedDir = import_node_path.default.resolve(dir);
        import_node_fs.default.mkdirSync(resolvedDir, { recursive: true });
        const cleanBase = import_node_path.default.basename(rawName).replace(/(\.psd)+$/i, "").trim() || "spread";
        const finalName = `${cleanBase}.psd`;
        const fullPath = import_node_path.default.join(resolvedDir, finalName);
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({ error: "Empty PSD data received" });
          return;
        }
        import_node_fs.default.writeFileSync(fullPath, req.body);
        res.json({ ok: true, path: fullPath, filename: finalName, bytes: req.body.length });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      }
    }
  );
  if (isProd) {
    const distPath = import_node_fs.default.existsSync(import_node_path.default.resolve(__dirname, "../dist")) ? import_node_path.default.resolve(__dirname, "../dist") : import_node_path.default.resolve(process.cwd(), "dist");
    app.use(import_express.default.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(import_node_path.default.join(distPath, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "127.0.0.1", () => {
    console.log(`RapidAlbum Studio server running on http://127.0.0.1:${PORT}`);
  });
}
createApp();
