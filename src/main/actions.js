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

const describe = {
  click: (a) => `Click (${Math.round(a.x)}, ${Math.round(a.y)})`,
  double_click: (a) => `Double-click (${Math.round(a.x)}, ${Math.round(a.y)})`,
  right_click: (a) => `Right-click (${Math.round(a.x)}, ${Math.round(a.y)})`,
  move: () => 'Move',
  drag: () => 'Drag',
  scroll: (a) => `Scroll ${a.dy > 0 || a.dx > 0 ? 'down' : 'up'}`,
  type: (a) => `Type "${String(a.text || '').slice(0, 24)}"`,
  key: (a) => `Key ${a.keys}`,
  wait: () => 'Wait',
  open: (a) => `Open ${a.target}`,
};

// ui: { cursor(localPoint, kind), status(text), pressingEscape(fn) }
async function run(actions, { signal, ui }) {
  const done = [];
  for (const a of actions || []) {
    if (signal && signal.aborted) return `stopped after ${done.length} actions`;
    await waitForUser(signal);
    if (signal && signal.aborted) return `stopped after ${done.length} actions`;
    ui.status((describe[a.type] || (() => a.type))(a));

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

module.exports = { run, startWatching, stopWatching };
