const $ = (id) => document.getElementById(id);
const mac = sky.platform === 'darwin';
const TEXT_FIELDS = ['openaiKey', 'chatBaseUrl', 'chatApiKey', 'chatModel', 'realtimeModel', 'transcribeModel'];
const NUMBER_FIELDS = ['screenshotWidth', 'maxSteps'];

let settings = {};
let perms = { screen: 'granted', accessibility: 'granted', microphone: 'granted' };
let askedPerm = false;

document.querySelectorAll('[data-t]').forEach((el) => {
  const v = t[el.dataset.t];
  if (typeof v === 'string') el.textContent = v;
});

function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 1200);
}

async function save(patch) {
  settings = await sky.invoke('settings:save', patch);
  toast(t.saved);
  render();
}

const hasModel = () =>
  settings.engine === 'chat' ? !!settings.chatApiKey || /localhost|127\.0\.0\.1/.test(settings.chatBaseUrl || '') : !!settings.openaiKey;
const permsDone = () => perms.screen === 'granted' && perms.accessibility === 'granted';

function render() {
  const chat = settings.engine === 'chat';
  $('chatKey').classList.toggle('hidden', !chat);
  $('realtimeKey').classList.toggle('hidden', chat);
  $('realtimeOpts').classList.toggle('hidden', chat);

  for (const [k, v] of Object.entries(perms)) {
    const row = document.querySelector(`.perm[data-perm="${k}"]`);
    row.classList.toggle('granted', v === 'granted');
    row.querySelector('.state').textContent = v === 'granted' ? `✓ ${t.granted}` : '';
  }
  $('restartBox').classList.toggle('show', mac && askedPerm && !permsDone());

  const steps = [mac ? $('stepPerms') : null, $('stepKey'), $('stepTry')].filter(Boolean);
  $('stepPerms').classList.toggle('hidden', !mac);
  const done = [mac ? permsDone() : null, hasModel(), false].filter((v) => v !== null);
  let currentSet = false;
  steps.forEach((el, i) => {
    const isDone = done[i];
    el.classList.toggle('done', isDone);
    const current = !isDone && !currentSet;
    if (current) currentSet = true;
    el.classList.toggle('current', current);
    el.querySelector('.num').textContent = isDone ? '✓' : String(i + 1);
  });

  const ready = hasModel() && (!mac || permsDone());
  $('try').disabled = !ready;
  const key = t.formatHotkey(settings.hotkeyActive || settings.hotkey);
  $('tryDesc').textContent = ready ? `${mac ? t.allDone : t.allDoneWin} ${t.step3Desc(key)}` : t.step3Desc(key);

  if (!$('hotkey').classList.contains('recording')) $('hotkey').textContent = key || '—';
  $('hotkeyNote').textContent =
    settings.hotkeyActive && settings.hotkeyActive !== settings.hotkey ? `${t.shortcutTaken}${t.formatHotkey(settings.hotkeyActive)}` : '';
}

async function refreshPerms() {
  perms = await sky.invoke('settings:permissions');
  render();
}

// ---- fields: autosave ----

for (const f of TEXT_FIELDS) {
  const el = $(f);
  let timer;
  el.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => save({ [f]: el.value.trim() }), 600);
  });
}
for (const f of NUMBER_FIELDS) $(f).addEventListener('change', () => save({ [f]: Number($(f).value) }));
$('engine').addEventListener('change', () => save({ engine: $('engine').value }));

$('reveal').onclick = () => {
  const el = $('openaiKey');
  el.type = el.type === 'password' ? 'text' : 'password';
  $('reveal').textContent = el.type === 'password' ? t.show : t.hideKey;
};

async function testKey(btn, payload) {
  const res = $('testResult');
  btn.disabled = true;
  btn.textContent = t.testing;
  res.className = 'result';
  res.textContent = '';
  const r = await sky.invoke('settings:test', payload);
  btn.disabled = false;
  btn.textContent = t.test;
  res.className = `result ${r.ok ? 'ok' : 'bad'}`;
  res.textContent = r.ok ? `✓ ${t.testOk}` : t.error(r.error).text;
}

$('test').onclick = () => testKey($('test'), { engine: 'realtime', key: $('openaiKey').value.trim() });
$('testChat').onclick = () =>
  testKey($('testChat'), { engine: 'chat', key: $('chatApiKey').value.trim(), baseUrl: $('chatBaseUrl').value.trim() });

$('getKey').onclick = (e) => {
  e.preventDefault();
  window.open('https://platform.openai.com/api-keys');
};
$('source').onclick = (e) => {
  e.preventDefault();
  window.open('https://github.com/runtime-si/Open-Skydive');
};

// ---- permissions ----

document.querySelectorAll('.perm').forEach((row) => {
  row.querySelector('.btn').onclick = async () => {
    askedPerm = true;
    perms = await sky.invoke('settings:request', row.dataset.perm);
    render();
  };
});
$('restart').onclick = () => sky.send('settings:relaunch');
$('try').onclick = () => sky.send('settings:try');

// ---- shortcut recorder ----

const CODE_KEYS = { Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backquote: '`', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };

function keyName(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return CODE_KEYS[code] || null;
}

function stopRecording() {
  $('hotkey').classList.remove('recording');
  window.removeEventListener('keydown', onRecordKey, true);
  sky.send('settings:recording', false);
  render();
}

function onRecordKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.key === 'Escape') return stopRecording();
  const key = keyName(e.code);
  if (!key) return;
  const mods = [];
  if (e.ctrlKey) mods.push('Control');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push(mac ? 'Command' : 'Super');
  if (!mods.length && !/^F\d/.test(key)) return;
  const accel = [...mods, key].join('+');
  $('hotkey').classList.remove('recording');
  window.removeEventListener('keydown', onRecordKey, true);
  save({ hotkey: accel }).then(() => sky.send('settings:recording', false));
}

$('hotkey').onclick = () => {
  if ($('hotkey').classList.contains('recording')) return stopRecording();
  $('hotkey').classList.add('recording');
  $('hotkey').textContent = t.shortcutPress;
  sky.send('settings:recording', true);
  window.addEventListener('keydown', onRecordKey, true);
};

// ---- init ----

async function init() {
  settings = await sky.invoke('settings:get');
  for (const f of [...TEXT_FIELDS, ...NUMBER_FIELDS, 'engine']) $(f).value = settings[f] ?? '';
  await refreshPerms();
  if (!$('setup').querySelector('.current') && !document.querySelector('details[open]')) $('try').focus();
}

window.addEventListener('focus', refreshPerms);
setInterval(() => document.hasFocus() && refreshPerms(), 2000);
init();
