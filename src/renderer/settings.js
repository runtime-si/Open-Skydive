const FIELDS = ['engine', 'openaiKey', 'realtimeModel', 'transcribeModel', 'chatBaseUrl', 'chatApiKey', 'chatModel', 'hotkey', 'screenshotWidth', 'maxSteps'];
const NUMBERS = new Set(['screenshotWidth', 'maxSteps']);
const $ = (id) => document.getElementById(id);

function showEngine() {
  const chat = $('engine').value === 'chat';
  $('chatOpts').classList.toggle('hidden', !chat);
  $('realtimeOpts').classList.toggle('hidden', chat);
}

function showHotkey(s) {
  $('hotkeyState').textContent = s.hotkeyActive
    ? `Active: ${s.hotkeyActive}${s.hotkeyActive !== s.hotkey ? ' (yours was taken by another app)' : ''}`
    : 'Could not register a shortcut. Try another one.';
}

async function refreshPerms() {
  const p = await sky.invoke('settings:permissions');
  for (const [k, v] of Object.entries(p)) {
    const el = document.querySelector(`[data-perm="${k}"]`);
    el.textContent = v === 'granted' ? 'Granted' : 'Not granted';
    el.className = v === 'granted' ? 'ok' : 'bad';
  }
}

async function init() {
  const s = await sky.invoke('settings:get');
  for (const f of FIELDS) $(f).value = s[f] ?? '';
  if (s.platform !== 'darwin') $('perms').classList.add('hidden');
  showEngine();
  showHotkey(s);
  refreshPerms();
}

$('engine').onchange = showEngine;

document.querySelectorAll('[data-req]').forEach((b) => {
  b.onclick = async () => {
    await sky.invoke('settings:request', b.dataset.req);
    refreshPerms();
  };
});

$('save').onclick = async () => {
  const patch = {};
  for (const f of FIELDS) patch[f] = NUMBERS.has(f) ? Number($(f).value) : $(f).value.trim();
  const s = await sky.invoke('settings:save', patch);
  showHotkey(s);
  $('saved').textContent = 'Saved';
  setTimeout(() => ($('saved').textContent = ''), 1500);
};

window.addEventListener('focus', refreshPerms);
init();
