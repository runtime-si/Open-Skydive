const { app, BrowserWindow, globalShortcut, ipcMain, Menu, Tray, screen, session, shell, systemPreferences, nativeImage } = require('electron');
const path = require('path');
const settings = require('./settings');
const capture = require('./capture');
const actions = require('./actions');
const { RealtimeEngine } = require('./realtime');
const { ChatEngine } = require('./chat');

const mac = process.platform === 'darwin';
const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, '..', 'assets');
const BAR_WIDTH = 620;
const BAR_HEIGHT = 64;
// Our windows stay out of screenshots so the model never sees them. Set
// SKYDIVE_SHOW_IN_CAPTURE=1 to record demo videos.
const HIDE_FROM_CAPTURE = !process.env.SKYDIVE_SHOW_IN_CAPTURE;

let bar = null;
let overlay = null;
let settingsWin = null;
let tray = null;
let engine = null;
let busy = false;
let barSide = 'center';
let registeredHotkey = null;

if (!app.requestSingleInstanceLock()) app.quit();

// ---------- windows ----------

const webPreferences = { preload: path.join(ROOT, 'preload.js'), backgroundThrottling: false };

function activeDisplay() {
  if (bar && !bar.isDestroyed() && bar.isVisible()) return screen.getDisplayMatching(bar.getBounds());
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function barPosition(display, side, height) {
  const wa = display.workArea;
  const x = side === 'left' ? wa.x + 16 : side === 'right' ? wa.x + wa.width - BAR_WIDTH - 16 : wa.x + Math.round((wa.width - BAR_WIDTH) / 2);
  return { x, y: wa.y + 10, width: BAR_WIDTH, height };
}

function createBar() {
  bar = new BrowserWindow({
    ...barPosition(activeDisplay(), barSide, BAR_HEIGHT),
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    ...(mac ? { type: 'panel' } : {}),
    webPreferences,
  });
  bar.setAlwaysOnTop(true, 'screen-saver');
  bar.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  bar.setContentProtection(HIDE_FROM_CAPTURE);
  bar.loadFile(path.join(ROOT, 'renderer', 'bar.html'));
  bar.on('moved', () => {
    const b = bar.getBounds();
    const wa = screen.getDisplayMatching(b).workArea;
    const center = b.x + b.width / 2 - wa.x;
    barSide = center < wa.width / 3 ? 'left' : center > (wa.width * 2) / 3 ? 'right' : 'center';
    bar.setBounds(barPosition(screen.getDisplayMatching(b), barSide, b.height), true);
    placeOverlay();
  });
}

function createOverlay() {
  overlay = new BrowserWindow({
    ...activeDisplay().bounds,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    webPreferences,
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setContentProtection(HIDE_FROM_CAPTURE);
  overlay.loadFile(path.join(ROOT, 'renderer', 'overlay.html'));
}

function placeOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setBounds(activeDisplay().bounds);
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.show(), settingsWin.focus();
  settingsWin = new BrowserWindow({
    width: 560,
    height: 720,
    title: 'Runtime Skydive Settings',
    resizable: true,
    backgroundColor: '#0e1116',
    webPreferences,
  });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(ROOT, 'renderer', 'settings.html'));
  if (mac) app.dock.show();
  settingsWin.on('closed', () => {
    settingsWin = null;
    if (mac) app.dock.hide();
  });
}

// ---------- bar visibility ----------

async function showBar() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  bar.setBounds(barPosition(display, barSide, bar.getBounds().height));
  placeOverlay();
  overlay.showInactive();
  bar.show();
  bar.focus();
  bar.webContents.send('bar:shown');
  warm();
}

function hideBar() {
  bar.hide();
  if (!busy) overlay.webContents.send('overlay:clear');
}

function toggleBar() {
  if (bar.isVisible() && bar.isFocused()) hideBar();
  else showBar();
}

// Hand keyboard focus back to the app the user was in, so typed keys land there.
function releaseFocus() {
  if (mac) {
    bar.hide();
    bar.showInactive();
  } else {
    bar.blur();
  }
}

// Open the screen stream and the model connection before the user finishes typing.
async function warm() {
  try {
    await capture.prepare(activeDisplay(), settings.load().screenshotWidth);
  } catch (e) {
    return ui.error(`Screen capture: ${e.message}`);
  }
  try {
    await getEngine().warm();
  } catch (e) {
    ui.error(e.message);
  }
}

// ---------- UI bridge used by the engines ----------

const toBar = (ch, ...a) => bar && !bar.isDestroyed() && bar.webContents.send(ch, ...a);
const toOverlay = (ch, ...a) => overlay && !overlay.isDestroyed() && overlay.webContents.send(ch, ...a);

const localize = (it) => {
  const out = { ...it };
  if (typeof it.x === 'number') Object.assign(out, capture.toLocal(it.x, it.y));
  if (typeof it.to_x === 'number') {
    const p = capture.toLocal(it.to_x, it.to_y);
    out.to_x = p.x;
    out.to_y = p.y;
  }
  if (typeof it.w === 'number') {
    const p = capture.toLocal(it.w, it.h);
    out.w = p.x;
    out.h = p.y;
  }
  if (Array.isArray(it.points)) out.points = it.points.map(([x, y]) => capture.toLocal(x, y));
  return out;
};

const ui = {
  status: (text) => toBar('bar:status', text),
  reply: (text) => toBar('bar:reply', text),
  clearReply: () => toBar('bar:reply', ''),
  transcript: (text, final) => toBar('bar:transcript', text, final),
  listening: (on) => toBar('bar:listening', on),
  error: (text) => toBar('bar:error', text),
  cursor: (p, kind) => toOverlay('overlay:cursor', p, kind),
  annotate: ({ items = [], clear }) => toOverlay('overlay:annotate', { items: items.map(localize), clear: !!clear }),
  pressingEscape: (fn) => {
    globalShortcut.unregister('Escape');
    try {
      fn();
    } finally {
      if (busy) setTimeout(registerEscape, 50);
    }
  },
};

// ---------- engine ----------

function getEngine() {
  if (engine) return engine;
  const s = settings.load();
  engine = s.engine === 'chat' ? new ChatEngine(s, ui) : new RealtimeEngine(s, ui);
  engine.on('busy', setBusy);
  return engine;
}

function resetEngine() {
  if (engine) engine.dispose();
  engine = null;
}

let lastEscape = 0;
function registerEscape() {
  if (globalShortcut.isRegistered('Escape')) return;
  globalShortcut.register('Escape', () => {
    const now = Date.now();
    if (now - lastEscape < 1000) stopTask();
    else ui.status('Press Esc again to stop');
    lastEscape = now;
  });
}

function setBusy(value) {
  busy = value;
  toBar('bar:busy', value);
  toOverlay('overlay:busy', value);
  if (value) {
    registerEscape();
    actions.startWatching((userActive) => ui.status(userActive ? 'You have control. Paused.' : 'Resuming'));
  } else {
    globalShortcut.unregister('Escape');
    actions.stopWatching();
    toOverlay('overlay:cursor', null);
  }
}

function stopTask() {
  if (engine) engine.stop();
  setBusy(false);
  ui.status('Stopped');
}

// ---------- IPC ----------

ipcMain.on('bar:submit', async (_e, text) => {
  try {
    await capture.prepare(activeDisplay(), settings.load().screenshotWidth);
    releaseFocus();
    await getEngine().sendText(text);
  } catch (e) {
    ui.error(e.message);
  }
});
ipcMain.on('bar:stop', stopTask);
ipcMain.on('bar:hide', hideBar);
ipcMain.on('bar:settings', openSettings);
ipcMain.on('bar:resize', (_e, height) => {
  const b = bar.getBounds();
  const h = Math.max(BAR_HEIGHT, Math.min(420, Math.round(height)));
  if (h !== b.height) bar.setBounds({ ...b, height: h });
});
ipcMain.handle('bar:mic', async (_e, on) => {
  if (!on) return true;
  if (mac && systemPreferences.getMediaAccessStatus('microphone') !== 'granted') {
    if (!(await systemPreferences.askForMediaAccess('microphone'))) throw new Error('Microphone access denied');
  }
  await capture.prepare(activeDisplay(), settings.load().screenshotWidth);
  await getEngine().warmVoice();
  releaseFocus();
  return true;
});
ipcMain.on('audio:chunk', (_e, base64) => engine && engine.audio(base64));

ipcMain.handle('settings:get', () => ({ ...settings.load(), hotkeyActive: registeredHotkey, platform: process.platform }));
ipcMain.handle('settings:save', (_e, patch) => {
  const s = settings.save(patch);
  resetEngine();
  registerHotkey();
  return { ...s, hotkeyActive: registeredHotkey };
});
ipcMain.handle('settings:permissions', () => permissions(false));
ipcMain.handle('settings:request', async (_e, kind) => {
  if (!mac) return permissions(false);
  if (kind === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
  if (kind === 'microphone') await systemPreferences.askForMediaAccess('microphone');
  if (kind === 'screen') {
    try {
      await capture.prepare(activeDisplay(), 320);
    } catch {}
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  }
  if (kind === 'accessibility') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');
  return permissions(false);
});

function permissions() {
  if (!mac) return { screen: 'granted', accessibility: 'granted', microphone: 'granted' };
  return {
    screen: systemPreferences.getMediaAccessStatus('screen'),
    accessibility: systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'denied',
    microphone: systemPreferences.getMediaAccessStatus('microphone'),
  };
}

// ---------- hotkey, tray, lifecycle ----------

function registerHotkey() {
  if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
  registeredHotkey = null;
  const wanted = settings.load().hotkey;
  for (const accel of [wanted, 'Control+Alt+Space']) {
    try {
      if (accel && globalShortcut.register(accel, toggleBar)) {
        registeredHotkey = accel;
        break;
      }
    } catch {}
  }
  if (tray) tray.setToolTip(`Runtime Skydive (${registeredHotkey || 'no hotkey'})`);
}

function createTray() {
  const icon = mac
    ? nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'))
    : nativeImage.createFromPath(path.join(ASSETS, 'icon.png')).resize({ width: 16, height: 16 });
  if (mac) icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Skydive', click: showBar },
      { label: 'Stop', click: stopTask },
      { type: 'separator' },
      { label: 'Settings…', click: openSettings },
      { label: 'Source code', click: () => shell.openExternal('https://github.com/runtime-si/Open-Skydive') },
      { type: 'separator' },
      { label: 'Quit', role: 'quit' },
    ]),
  );
  if (!mac) tray.on('click', showBar);
}

app.on('second-instance', () => showBar());
app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  resetEngine();
});

app.whenReady().then(() => {
  if (mac) app.dock.hide();
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  createBar();
  createOverlay();
  createTray();
  registerHotkey();
  screen.on('display-removed', placeOverlay);
  screen.on('display-metrics-changed', placeOverlay);

  const s = settings.load();
  const p = permissions();
  const needsSetup = !(s.engine === 'chat' ? s.chatApiKey || /localhost|127\.0\.0\.1/.test(s.chatBaseUrl) : s.openaiKey);
  if (needsSetup || p.screen !== 'granted' || p.accessibility !== 'granted') openSettings();
  else showBar();
});
