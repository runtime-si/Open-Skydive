const { shell } = require('electron');
const { execFile } = require('child_process');
const input = require('./input');
const capture = require('./capture');

const mac = process.platform === 'darwin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Takeover: if the real cursor moves somewhere we didn't put it, the user is driving.
const takeover = {
  agentPos: null,
  agentMovedAt: 0,
  userActiveAt: 0,
  timer: null,
  onChange: () => {},
};

function startWatching(onChange) {
  takeover.onChange = onChange;
  takeover.agentPos = input.cursor();
  clearInterval(takeover.timer);
  takeover.timer = setInterval(() => {
    const p = input.cursor();
    const a = takeover.agentPos;
    if (a && Math.hypot(p.x - a.x, p.y - a.y) > 4 && Date.now() - takeover.agentMovedAt > 150) {
      if (!userActive()) takeover.onChange(true);
      takeover.userActiveAt = Date.now();
    }
    takeover.agentPos = p;
  }, 80);
}

function stopWatching() {
  clearInterval(takeover.timer);
  takeover.timer = null;
  takeover.userActiveAt = 0;
}

const userActive = () => Date.now() - takeover.userActiveAt < 1200;

async function waitForUser(signal) {
  if (!userActive()) return;
  while (userActive()) {
    if (signal && signal.aborted) return;
    await sleep(50);
  }
  takeover.onChange(false);
}

function markAgentMove(p) {
  takeover.agentPos = p;
  takeover.agentMovedAt = Date.now();
}

function openTarget(target) {
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(target) || /^www\./i.test(target);
  if (isUrl) return shell.openExternal(target.startsWith('www.') ? `https://${target}` : target);
  const isPath = /[\\/]/.test(target) || /^[a-z]:/i.test(target);
  if (isPath) return shell.openPath(target);
  if (mac) {
    return new Promise((resolve, reject) =>
      execFile('open', ['-a', target], (err) => (err ? reject(new Error(`No app named "${target}"`)) : resolve())),
    );
  }
  return (async () => {
    input.key('command');
    await sleep(350);
    await input.type(target);
    await sleep(450);
    input.key('enter');
  })();
}

const TYPES = ['click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'key', 'wait', 'open'];

// Models sometimes drop "type" and send e.g. {"click": true, "x": 1, "y": 2} or {"text": "hi"}.
function normalize(a) {
  if (!a || typeof a !== 'object') return { type: 'unknown' };
  if (TYPES.includes(a.type)) return a;
  if (TYPES.includes(a.action)) return { ...a, type: a.action };
  const flag = TYPES.find((t) => a[t] === true || (typeof a[t] === 'string' && t !== 'type'));
  if (flag) return { ...a, type: flag, ...(flag === 'key' && typeof a.key === 'string' ? { keys: a.key } : {}), ...(flag === 'open' && typeof a.open === 'string' ? { target: a.open } : {}) };
  if (typeof a.to_x === 'number') return { ...a, type: 'drag' };
  if (typeof a.dy === 'number' || typeof a.dx === 'number') return { ...a, type: 'scroll' };
  if (typeof a.text === 'string') return { ...a, type: 'type' };
  if (typeof a.keys === 'string') return { ...a, type: 'key' };
  if (typeof a.target === 'string') return { ...a, type: 'open' };
  if (typeof a.ms === 'number') return { ...a, type: 'wait' };
  if (typeof a.x === 'number' && typeof a.y === 'number') return { ...a, type: 'click' };
  return { ...a, type: String(a.type || 'unknown') };
}

const detail = (a) => {
  if (a.type === 'type') return String(a.text || '').replace(/\s+/g, ' ').slice(0, 40);
  if (a.type === 'key') return a.keys;
  if (a.type === 'open') return a.target;
  return '';
};

// ui: { cursor(localPoint, kind), status({ kind, detail }), pressingEscape(fn) }
async function run(actions, { signal, ui }) {
  const done = [];
  for (const raw of actions || []) {
    const a = normalize(raw);
    if (signal && signal.aborted) return `stopped after ${done.length} actions`;
    await waitForUser(signal);
    if (signal && signal.aborted) return `stopped after ${done.length} actions`;
    ui.status({ kind: a.type, detail: detail(a) });

    const hasPoint = typeof a.x === 'number' && typeof a.y === 'number';
    const pt = hasPoint ? capture.toScreen(a.x, a.y) : null;
    if (pt) {
      ui.cursor(capture.toLocal(a.x, a.y), a.type);
      markAgentMove(pt);
    }

    try {
      switch (a.type) {
        case 'click':
          input.click(pt.x, pt.y);
          break;
        case 'double_click':
          input.click(pt.x, pt.y, { double: true });
          break;
        case 'right_click':
          input.click(pt.x, pt.y, { button: 'right' });
          break;
        case 'move':
          input.move(pt.x, pt.y);
          break;
        case 'drag': {
          const end = capture.toScreen(a.to_x, a.to_y);
          input.drag(pt.x, pt.y, end.x, end.y);
          markAgentMove(end);
          ui.cursor(capture.toLocal(a.to_x, a.to_y), 'move');
          break;
        }
        case 'scroll':
          input.scroll(pt && pt.x, pt && pt.y, a.dx || 0, a.dy || 0);
          break;
        case 'type':
          await input.type(a.text);
          break;
        case 'key':
          if (/(^|\+|\s)(esc|escape)$/i.test(a.keys || '')) ui.pressingEscape(() => input.key(a.keys));
          else input.key(a.keys);
          break;
        case 'wait':
          await sleep(Math.min(a.ms || 500, 5000));
          break;
        case 'open':
          await openTarget(String(a.target || ''));
          await sleep(250);
          break;
        default:
          throw new Error(`unknown action ${a.type}`);
      }
      done.push(a.type);
      if (a.type === 'click' || a.type === 'double_click' || a.type === 'right_click') await sleep(25);
    } catch (e) {
      return `ran ${done.length} actions, then "${a.type}" failed: ${e.message}`;
    }
  }
  return `ok, ran ${done.length} actions`;
}

module.exports = { run, normalize, startWatching, stopWatching };
