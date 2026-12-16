// Mouse and keyboard, via libnut. All coordinates here are global screen DIPs.
const { clipboard, screen } = require('electron');

const mac = process.platform === 'darwin';
const nut = require(`@nut-tree-fork/libnut-${process.platform}`);
nut.setMouseDelay(0);
nut.setKeyboardDelay(0);

const SCROLL_UNIT = mac ? 80 : 120;

const MODIFIERS = {
  cmd: 'command', command: 'command', meta: 'command', super: 'command', win: 'command', windows: 'command',
  ctrl: 'control', control: 'control',
  alt: 'alt', option: 'alt', opt: 'alt',
  shift: 'shift',
};

const KEY_ALIASES = {
  return: 'enter', esc: 'escape', del: 'delete', bksp: 'backspace',
  pgup: 'pageup', pgdn: 'pagedown', page_up: 'pageup', page_down: 'pagedown',
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
  spacebar: 'space', ' ': 'space', plus: '+',
};

const toNative = (p) => (mac ? p : screen.dipToScreenPoint(p));

function move(x, y) {
  const p = toNative({ x: Math.round(x), y: Math.round(y) });
  nut.moveMouse(p.x, p.y);
}

function click(x, y, { button = 'left', double = false } = {}) {
  move(x, y);
  nut.mouseClick(button, double);
}

function drag(x, y, toX, toY) {
  move(x, y);
  nut.mouseToggle('down', 'left');
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const p = toNative({ x: Math.round(x + ((toX - x) * i) / steps), y: Math.round(y + ((toY - y) * i) / steps) });
    nut.dragMouse(p.x, p.y);
  }
  nut.mouseToggle('up', 'left');
}

function scroll(x, y, dx = 0, dy = 0) {
  if (x != null && y != null) move(x, y);
  nut.scrollMouse(Math.round((mac ? -dx : dx) * SCROLL_UNIT), Math.round(-dy * SCROLL_UNIT));
}

function parseCombo(combo) {
  const parts = String(combo).toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
  if (combo.endsWith('++')) parts.push('+');
  const mods = [];
  let key = null;
  for (const part of parts) {
    if (MODIFIERS[part]) mods.push(MODIFIERS[part]);
    else key = KEY_ALIASES[part] || part;
  }
  return { key, mods };
}

function key(combo) {
  for (const single of String(combo).split(/\s+/).filter(Boolean)) {
    const { key: k, mods } = parseCombo(single);
    if (k) nut.keyTap(k, mods);
    else if (mods.length) mods.forEach((m) => nut.keyTap(m));
  }
}

// Pasting is far faster than synthesising keystrokes and handles any script (CJK, emoji).
async function type(text) {
  if (!text) return;
  const trailingEnter = text.endsWith('\n');
  const body = trailingEnter ? text.slice(0, -1) : text;
  if (body.length <= 2 && /^[\x20-\x7e]*$/.test(body)) {
    nut.typeString(body);
  } else if (body) {
    const previous = clipboard.readText();
    clipboard.writeText(body);
    nut.keyTap('v', [mac ? 'command' : 'control']);
    setTimeout(() => clipboard.writeText(previous), 400);
    await new Promise((r) => setTimeout(r, 30));
  }
  if (trailingEnter) nut.keyTap('enter');
}

function cursor() {
  return screen.getCursorScreenPoint();
}

module.exports = { move, click, drag, scroll, key, type, cursor, parseCombo };
