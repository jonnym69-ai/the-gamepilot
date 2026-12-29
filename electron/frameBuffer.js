/**
 * End-of-session frame buffer.
 *
 * While a game session is tracked, grabs one low-res screen frame every
 * INTERVAL_MS into a rolling ~90s buffer. When the session ends, the last
 * few distinct frames are written to <userData>/session-captures/<game>/ as
 * JPEGs named to match the capture indexer's filename contract, so they flow
 * through list-captures and pick up session-window attribution like any
 * other capture. Frames never leave the machine.
 */

const fs = require('fs');
const path = require('path');
const { app, desktopCapturer } = require('electron');

const INTERVAL_MS = 5000;
const BUFFER_WINDOW_MS = 90000;
const MAX_BUFFER_FRAMES = 24;
const FRAME_WIDTH = 960;
const JPEG_QUALITY = 70;
const MAX_SAVED_FRAMES = 3;
const MIN_PICK_GAP_MS = 12000;
const LUMA_DARK_THRESHOLD = 6; // avg 0-255; below this the frame is treated as a black screen
const MAX_GAME_DIR_FILES = 60; // prune oldest auto-captures per game

const buffers = new Map(); // gameName -> { gameName, frames: [], timer }

const getCaptureRoot = () => path.join(app.getPath('userData'), 'session-captures');

// eslint-disable-next-line no-control-regex
const ILLEGAL_NAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

const slugify = (value) =>
  String(value || 'game')
    .replace(ILLEGAL_NAME_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim() || 'game';

const sanitizeFileTitle = (value) => slugify(value).replace(/[. ]+$/g, '');

const pad = (n) => String(n).padStart(2, '0');

const formatStamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
};

// 8x8 luma signature — cheap near-duplicate detection without storing images.
const frameSignature = (bitmap, width, height) => {
  const sig = new Array(64).fill(0);
  if (!bitmap || !width || !height) return sig;
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      const x = Math.min(width - 1, Math.floor(((gx + 0.5) / 8) * width));
      const y = Math.min(height - 1, Math.floor(((gy + 0.5) / 8) * height));
      const i = (y * width + x) * 4;
      const b = bitmap[i];
      const g = bitmap[i + 1];
      const r = bitmap[i + 2];
      sig[gy * 8 + gx] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
  }
  return sig;
};

const signatureDiff = (a, b) => {
  if (!a || !b || a.length !== b.length) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
};

const meanLuma = (sig) => (sig && sig.length ? sig.reduce((s, v) => s + v, 0) / sig.length : 0);

const grabFrame = async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: FRAME_WIDTH, height: Math.round((FRAME_WIDTH * 9) / 16) },
    fetchWindowIcons: false,
  });
  const source = sources && sources[0];
  const image = source?.thumbnail;
  if (!image || image.isEmpty()) return null;
  const { width, height } = image.getSize();
  const bitmap = image.getBitmap();
  const sig = frameSignature(bitmap, width, height);
  return { jpeg: image.toJPEG(JPEG_QUALITY), sig, lum: meanLuma(sig) };
};

const tick = async (key) => {
  const buffer = buffers.get(key);
  if (!buffer) return;
  try {
    const frame = await grabFrame();
    if (!frame) return;
    buffer.frames.push({ at: Date.now(), ...frame });
    const cutoff = Date.now() - BUFFER_WINDOW_MS;
    buffer.frames = buffer.frames.filter((f) => f.at >= cutoff).slice(-MAX_BUFFER_FRAMES);
  } catch (error) {
    // Capture failures (driver hiccups, session locks) shouldn't kill the buffer.
    if (!buffer.warned) {
      buffer.warned = true;
      console.warn('[FrameBuffer] capture tick failed:', error?.message || error);
    }
  }
};

const pickFrames = (frames) => {
  // Newest-first greedy pick with a minimum gap; prefers non-dark, distinct
  // frames but falls back to whatever exists so dark games still get captures.
  const sorted = [...frames].sort((a, b) => b.at - a.at);
  const pick = (skipDark, dedupe) => {
    const chosen = [];
    for (const frame of sorted) {
      if (chosen.length >= MAX_SAVED_FRAMES) break;
      if (skipDark && frame.lum < LUMA_DARK_THRESHOLD) continue;
      if (dedupe && chosen.some((c) => signatureDiff(c.sig, frame.sig) < 4)) continue;
      if (chosen.length > 0 && chosen[chosen.length - 1].at - frame.at < MIN_PICK_GAP_MS) continue;
      chosen.push(frame);
    }
    return chosen;
  };
  const bright = pick(true, true);
  return bright.length > 0 ? bright : pick(false, false);
};

const pruneGameDir = (dir) => {
  try {
    const files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const fp = path.join(dir, e.name);
        let mtime = 0;
        try {
          mtime = fs.statSync(fp).mtimeMs;
        } catch {
          /* keep 0 */
        }
        return { fp, mtime };
      })
      .sort((a, b) => b.mtime - a.mtime);
    files.slice(MAX_GAME_DIR_FILES).forEach((f) => {
      try {
        fs.unlinkSync(f.fp);
      } catch {
        /* best effort */
      }
    });
  } catch {
    /* dir may not exist yet */
  }
};

const writeFrames = (gameName, frames) => {
  const dir = path.join(getCaptureRoot(), slugify(gameName));
  fs.mkdirSync(dir, { recursive: true });
  const title = sanitizeFileTitle(gameName);
  const written = [];
  // Oldest→newest so filenames read chronologically.
  const ordered = [...frames].sort((a, b) => a.at - b.at);
  ordered.forEach((frame, index) => {
    const stamp = formatStamp(frame.at);
    const suffix = ordered.length > 1 ? ` (${index + 1})` : '';
    const name = `${title} ${stamp}${suffix}.jpg`;
    const filePath = path.join(dir, name);
    try {
      fs.writeFileSync(filePath, frame.jpeg);
      written.push({
        dir,
        name,
        filePath,
        fileUrl: `file:///${filePath.replace(/\\/g, '/')}`,
        capturedAt: frame.at,
        kind: 'image',
        titleHint: gameName,
        source: 'gamepilot-auto',
      });
    } catch (error) {
      console.warn('[FrameBuffer] failed to write frame:', error?.message || error);
    }
  });
  pruneGameDir(dir);
  return written;
};

const clearBuffer = (gameName) => {
  const buffer = buffers.get(gameName);
  if (!buffer) return;
  buffers.delete(gameName);
  if (buffer.timer) clearInterval(buffer.timer);
};

const startBuffer = (gameName) => {
  if (!gameName || typeof gameName !== 'string') return { ok: false, error: 'invalid-game' };
  // Fresh session — drop any stale frames for this game without flushing them.
  clearBuffer(gameName);
  const key = gameName;
  buffers.set(key, { gameName, frames: [], timer: null, warned: false });
  const buffer = buffers.get(key);
  buffer.timer = setInterval(() => tick(key), INTERVAL_MS);
  tick(key); // warm the buffer immediately
  return { ok: true };
};

const stopBuffer = (gameName) => {
  const buffer = buffers.get(gameName);
  if (!buffer) return { ok: true, captures: [] };
  buffers.delete(gameName);
  if (buffer.timer) clearInterval(buffer.timer);
  const frames = pickFrames(buffer.frames);
  if (frames.length === 0) return { ok: true, captures: [] };
  const captures = writeFrames(buffer.gameName, frames);
  return { ok: true, captures };
};

const stopAllBuffers = () => {
  Array.from(buffers.keys()).forEach((key) => {
    const buffer = buffers.get(key);
    if (buffer?.timer) clearInterval(buffer.timer);
  });
  buffers.clear();
};

function registerIpcHandlers(ipcMain) {
  ipcMain.handle('frame-buffer-start', async (_event, payload = {}) => startBuffer(payload?.gameName));
  ipcMain.handle('frame-buffer-stop', async (_event, payload = {}) => stopBuffer(payload?.gameName));
}

module.exports = {
  registerIpcHandlers,
  startBuffer,
  stopBuffer,
  stopAllBuffers,
  pickFrames,
  frameSignature,
  signatureDiff,
  meanLuma,
  formatStamp,
  slugify,
  sanitizeFileTitle,
  getCaptureRoot,
  INTERVAL_MS,
  BUFFER_WINDOW_MS,
  MAX_SAVED_FRAMES,
  MIN_PICK_GAP_MS,
};
