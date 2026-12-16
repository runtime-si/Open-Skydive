const $ = (id) => document.getElementById(id);
const prompt = $('prompt');
const micBtn = $('mic');

let mic = null; // { ctx, stream, node }
let transcript = '';

function fit() {
  requestAnimationFrame(() => sky.send('bar:resize', $('shell').offsetHeight + 8));
}

function set(id, text) {
  $(id).textContent = text || '';
  fit();
}

prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && prompt.value.trim()) {
    const text = prompt.value.trim();
    prompt.value = '';
    set('error', '');
    set('transcript', '');
    set('status', '');
    sky.send('bar:submit', text);
  } else if (e.key === 'Escape' && !document.body.classList.contains('busy')) {
    sky.send('bar:hide');
  }
});

$('stop').onclick = () => sky.send('bar:stop');
$('gear').onclick = () => sky.send('bar:settings');
$('close').onclick = () => sky.send('bar:hide');
micBtn.onclick = () => (mic ? stopMic() : startMic());

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function startMic() {
  set('error', '');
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
  } catch (e) {
    set('error', String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

function stopMic() {
  if (!mic) return;
  mic.stream.getTracks().forEach((t) => t.stop());
  mic.ctx.close();
  mic = null;
  micBtn.classList.remove('on');
  sky.invoke('bar:mic', false);
}

sky.on('bar:shown', () => {
  prompt.focus();
  fit();
});
sky.on('bar:busy', (busy) => {
  document.body.classList.toggle('busy', busy);
  if (!busy) set('status', '');
});
sky.on('bar:status', (t) => set('status', t));
sky.on('bar:reply', (t) => set('reply', t));
sky.on('bar:error', (t) => set('error', t));
sky.on('bar:listening', (on) => micBtn.classList.toggle('hearing', on));
sky.on('bar:transcript', (t, final) => {
  if (final) {
    transcript = '';
    set('transcript', t);
  } else {
    transcript += t;
    set('transcript', transcript);
  }
});

fit();
