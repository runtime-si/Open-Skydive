// Keeps a live video stream of one display open in a hidden window, so a screenshot is
// just "grab the latest frame" (a few ms) instead of a fresh OS capture (100ms+).
const { BrowserWindow, desktopCapturer, ipcMain, screen } = require('electron');
const path = require('path');

let win = null;
let ready = null;
let current = null; // { displayId, width, height, display }
let seq = 0;
const pending = new Map();

ipcMain.on('capture:reply', (_e, id, result) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  result && result.error ? p.reject(new Error(result.error)) : p.resolve(result);
});

function call(method, args, timeout = 4000) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    win.webContents.send('capture:call', id, method, args);
    setTimeout(() => {
      if (pending.delete(id)) reject(new Error(`capture ${method} timed out`));
    }, timeout);
  });
}

function ensureWindow() {
  if (win && !win.isDestroyed()) return ready;
  win = new BrowserWindow({
    show: false,
    width: 200,
    height: 200,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      backgroundThrottling: false,
    },
  });
  ready = new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  win.loadFile(path.join(__dirname, '..', 'renderer', 'capture.html'));
  current = null;
  return ready;
}

async function sourceFor(display) {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const all = screen.getAllDisplays();
  return (
    sources.find((s) => String(s.display_id) === String(display.id)) ||
    sources[all.findIndex((d) => d.id === display.id)] ||
    sources[0]
  );
}

// Starts (or retargets) the stream for the given display.
async function prepare(display, maxWidth) {
  await ensureWindow();
  const width = Math.min(maxWidth, Math.round(display.size.width * display.scaleFactor));
  const height = Math.round((width * display.size.height) / display.size.width);
  if (current && current.displayId === display.id && current.width === width) {
    current.display = display;
    return current;
  }
  const source = await sourceFor(display);
  if (!source) throw new Error('No screen source. Is screen recording allowed?');
  await call('start', { sourceId: source.id, width, height }, 8000);
  current = { displayId: display.id, width, height, display };
  return current;
}

async function grab({ settle = false } = {}) {
  if (!current) throw new Error('capture not started');
  const r = await call('grab', { settle, width: current.width, height: current.height });
  return { dataUrl: r.dataUrl, width: current.width, height: current.height, display: current.display };
}

// Models aim much better in a normalized 0-1000 space with a labeled grid drawn on the
// screenshot than in raw pixels (measured: ~250px mean error down to ~20px).
const SCALE = 1000;

// Normalized point -> global DIP.
function toScreen(x, y) {
  const { display } = current;
  return {
    x: display.bounds.x + (x * display.bounds.width) / SCALE,
    y: display.bounds.y + (y * display.bounds.height) / SCALE,
  };
}

// Normalized point -> DIP relative to the display (overlay window space).
function toLocal(x, y) {
  const { display } = current;
  return { x: (x * display.bounds.width) / SCALE, y: (y * display.bounds.height) / SCALE };
}

function info() {
  return current;
}

function stop() {
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  current = null;
}

module.exports = { prepare, grab, toScreen, toLocal, info, stop };
