const $ = (id) => document.getElementById(id);
const prompt = $('prompt');
const micBtn = $('mic');

const CALM = new Set(['paused', 'stopped', 'stepLimit', 'escAgain', 'resuming']);

const state = {
  busy: false,
  listening: false,
  hearing: false,
  released: false,
  request: '',
  transcript: '',
  status: null,
  reply: '',
  error: null,
  hotkey: '',
};

let mic = null; // { ctx, stream, node }

function statusText(s) {
  if (!s) return '';
  if (s.kind === 'thinking') return `${t.thinking}…`;
  if (t.act[s.kind]) return `${t.act[s.kind]}${s.detail ? ` “${s.detail}”` : ''}…`;
  return t[s.kind] || '';
}

function show(id, text) {
  const el = $(id);
  el.classList.toggle('empty', !text);
  return el;
}

function render() {
  document.body.classList.toggle('busy', state.busy);

  prompt.placeholder = state.listening ? (state.hearing ? t.hearing : t.listening) : state.released ? t.focusHint : t.placeholder;

  const idle = !state.busy && !state.request && !state.reply && !state.error && !state.transcript && !prompt.value;
  show('suggestions', idle ? 'x' : '');

  show('request', state.request).textContent = state.request ? `${t.you}: ${state.request}` : '';
  show('transcript', state.listening && state.transcript ? 'x' : '').textContent = state.transcript;

  const st = statusText(state.status);
  show('status', st).classList.toggle('calm', !!state.status && CALM.has(state.status.kind));
  $('statusText').textContent = st;

  show('reply', state.reply).textContent = state.reply;

  show('error', state.error ? 'x' : '');
  $('errorText').textContent = state.error ? state.error.text : '';
  $('errorAction').style.display = state.error && state.error.settings ? '' : 'none';

  const hint = state.busy ? t.busyHint : idle ? t.idleHint(t.formatHotkey(state.hotkey)) : '';
  show('hint', hint).textContent = hint;

  micBtn.title = mic ? t.micStop : t.micStart;
  requestAnimationFrame(() => sky.send('bar:resize', $('shell').offsetHeight + 8));
}

function submit(text) {
  if (!text) return;
  Object.assign(state, { request: text, reply: '', error: null, status: { kind: 'thinking' }, transcript: '' });
  prompt.value = '';
  render();
  sky.send('bar:submit', text);
}

// static labels
$('gear').title = t.settings;
$('close').title = t.hide;
$('stop').title = `${t.stop} (Esc Esc)`;
document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = t[el.dataset.t]));
$('errorAction').textContent = t.openSettings;
for (const s of t.suggestions) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.textContent = s;
  b.onclick = () => submit(s);
  $('suggestions').appendChild(b);
}

prompt.addEventListener('input', render);
prompt.addEventListener('focus', () => {
  if (state.released) {
    state.released = false;
    render();
  }
});
prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) submit(prompt.value.trim());
  else if (e.key === 'Escape' && !state.busy) sky.send('bar:hide');
});

$('stop').onclick = () => sky.send('bar:stop');
$('gear').onclick = () => sky.send('bar:settings');
$('errorAction').onclick = () => sky.send('bar:settings');
$('close').onclick = () => sky.send('bar:hide');
micBtn.onclick = () => (mic ? stopMic() : startMic());

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function startMic() {
  state.error = null;
  try {
    await sky.invoke('bar:mic', true);
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext({ sampleRate: 24000 });
    await ctx.audioWorklet.addModule('audio-worklet.js');
    const node = new AudioWorkletNode(ctx, 'pcm-writer');
    node.port.onmessage = ({ data }) => {
      sky.send('audio:chunk', toBase64(data.pcm));
      micBtn.style.setProperty('--level', Math.min(1, data.peak * 2.5).toFixed(2));
    };
    ctx.createMediaStreamSource(stream).connect(node);
    mic = { ctx, stream, node };
    micBtn.classList.add('on');
    state.listening = true;
  } catch (e) {
    state.error = t.error(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
  render();
}

function stopMic() {
  if (!mic) return;
  mic.stream.getTracks().forEach((tr) => tr.stop());
  mic.ctx.close();
  mic = null;
  micBtn.classList.remove('on');
  Object.assign(state, { listening: false, hearing: false, transcript: '' });
  sky.invoke('bar:mic', false);
  render();
}

sky.on('bar:shown', () => {
  prompt.focus();
  state.released = false;
  if (!state.busy) Object.assign(state, { request: '', reply: '', error: null, status: null });
  render();
});
sky.on('bar:released', () => {
  state.released = true;
  render();
});
sky.on('bar:busy', (busy) => {
  state.busy = busy;
  if (!busy && state.status && !CALM.has(state.status.kind)) state.status = null;
  render();
});
sky.on('bar:status', (s) => {
  state.status = s;
  render();
});
sky.on('bar:reply', (text) => {
  state.reply = text;
  render();
});
sky.on('bar:error', (raw) => {
  state.error = t.error(raw);
  state.status = null;
  render();
});
sky.on('bar:listening', (on) => {
  state.hearing = on;
  render();
});
sky.on('bar:transcript', (text, final) => {
  if (final) {
    if (text.trim()) Object.assign(state, { request: text.trim(), reply: '', error: null });
    state.transcript = '';
  } else {
    state.transcript += text;
  }
  render();
});

sky.invoke('settings:get').then((s) => {
  state.hotkey = s.hotkeyActive || s.hotkey;
  render();
});

render();
