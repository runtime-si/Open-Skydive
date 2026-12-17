// Holds the latest frame of the screen stream and tracks when the screen last changed.
let reader = null;
let latest = null;
let lastChange = 0;
let prevThumb = null;
const thumb = new OffscreenCanvas(48, 30);
const thumbCtx = thumb.getContext('2d', { willReadFrequently: true });

function changed(frame) {
  thumbCtx.drawImage(frame, 0, 0, thumb.width, thumb.height);
  const data = thumbCtx.getImageData(0, 0, thumb.width, thumb.height).data;
  const prev = prevThumb;
  prevThumb = data;
  if (!prev) return true;
  let diff = 0;
  for (let i = 0; i < data.length; i += 4) diff += Math.abs(data[i] - prev[i]) + Math.abs(data[i + 1] - prev[i + 1]);
  return diff > thumb.width * thumb.height * 0.6;
}

async function pump(r) {
  while (reader === r) {
    const { value, done } = await r.read();
    if (done || reader !== r) {
      value && value.close();
      break;
    }
    if (changed(value)) lastChange = performance.now();
    latest && latest.close();
    latest = value;
  }
}

async function start({ sourceId, width, height }) {
  if (reader) {
    const old = reader;
    reader = null;
    old.cancel().catch(() => {});
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: sourceId,
        maxWidth: width,
        maxHeight: height,
        maxFrameRate: 30,
      },
    },
  });
  const track = stream.getVideoTracks()[0];
  reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
  pump(reader);
  const t0 = performance.now();
  while (!latest && performance.now() - t0 < 3000) await sleep(16);
  if (!latest) throw new Error('screen stream produced no frames');
  return true;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Wait until the screen has been still for a moment, so we look after the UI reacted.
async function settle() {
  const t0 = performance.now();
  await sleep(60);
  while (performance.now() - t0 < 900) {
    if (performance.now() - lastChange > 110) break;
    await sleep(20);
  }
}

async function grab({ settle: wait, width, height }) {
  if (wait) await settle();
  if (!latest) throw new Error('no frame yet');
  const frame = latest.clone();
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d').drawImage(frame, 0, 0, width, height);
  frame.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
  const dataUrl = await new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.readAsDataURL(blob);
  });
  return { dataUrl };
}

const methods = { start, grab };

window.sky.on('capture:call', async (id, method, args) => {
  try {
    window.sky.send('capture:reply', id, await methods[method](args));
  } catch (e) {
    window.sky.send('capture:reply', id, { error: String(e && e.message ? e.message : e) });
  }
});
