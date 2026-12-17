const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const SECRET_KEYS = ['openaiKey', 'chatApiKey'];

const DEFAULTS = {
  engine: 'realtime',
  openaiKey: '',
  realtimeModel: 'gpt-realtime',
  realtimeUrl: 'wss://api.openai.com/v1/realtime',
  transcribeModel: 'gpt-4o-mini-transcribe',
  chatBaseUrl: 'https://api.openai.com/v1',
  chatApiKey: '',
  chatModel: 'gpt-6.3-astra',
  chatApi: 'auto',
  chatReasoningEffort: 'low',
  hotkey: 'Alt+Space',
  screenshotWidth: 1280,
  maxSteps: 60,
};

const file = () => path.join(app.getPath('userData'), 'settings.json');

function encrypt(value) {
  if (!value || !safeStorage.isEncryptionAvailable()) return value;
  return 'enc:' + safeStorage.encryptString(value).toString('base64');
}

function decrypt(value) {
  if (typeof value !== 'string' || !value.startsWith('enc:')) return value;
  try {
    return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
  } catch {
    return '';
  }
}

let cache = null;

function load() {
  if (cache) return cache;
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {}
  for (const k of SECRET_KEYS) stored[k] = decrypt(stored[k]);
  cache = { ...DEFAULTS, ...stored };
  if (!cache.openaiKey && process.env.OPENAI_API_KEY) cache.openaiKey = process.env.OPENAI_API_KEY;
  return cache;
}

function save(patch) {
  cache = { ...load(), ...patch };
  const out = { ...cache };
  for (const k of SECRET_KEYS) out[k] = encrypt(out[k]);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(out, null, 2));
  return cache;
}

module.exports = { load, save, DEFAULTS };
