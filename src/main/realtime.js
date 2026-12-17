// OpenAI Realtime engine. One warm WebSocket per session: mic audio streams in, screenshots
// are added as image items, and tool calls are executed the moment each one finishes
// streaming, before the rest of the response arrives.
const EventEmitter = require('events');
const WebSocket = require('ws');
const capture = require('./capture');
const { systemPrompt, realtimeTools } = require('./prompt');
const { executeTool } = require('./tools');

const KEEP_IMAGES = 2;
const IDLE_CLOSE_MS = 10 * 60 * 1000;

class RealtimeSocket extends EventEmitter {
  constructor({ url, key }) {
    super();
    this.url = url;
    this.key = key;
    this.ws = null;
    this.opening = null;
  }

  open(session) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url, { headers: { Authorization: `Bearer ${this.key}` } });
      this.ws = ws;
      ws.on('open', () => {
        this.send({ type: 'session.update', session });
        resolve();
      });
      ws.on('message', (raw) => {
        let ev;
        try {
          ev = JSON.parse(raw.toString());
        } catch {
          return;
        }
        this.emit('event', ev);
      });
      ws.on('error', (err) => {
        reject(err);
        this.emit('error', err);
      });
      ws.on('close', () => {
        if (this.ws === ws) this.ws = null;
        this.emit('close');
      });
    }).finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  get isOpen() {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  send(obj) {
    if (this.isOpen) this.ws.send(JSON.stringify(obj));
  }

  close() {
    if (this.ws) this.ws.close();
    this.ws = null;
  }
}

class RealtimeEngine extends EventEmitter {
  constructor(settings, ui) {
    super();
    this.settings = settings;
    this.ui = ui;
    this.socket = null;
    this.running = false;
    this.responseActive = false;
    this.wantResponse = false;
    this.calls = [];
    this.chain = Promise.resolve();
    this.images = [];
    this.steps = 0;
    this.controller = new AbortController();
    this.idleTimer = null;
    this.text = '';
  }

  session() {
    const shot = capture.info() || { width: 1280, height: 800 };
    return {
      type: 'realtime',
      model: this.settings.realtimeModel,
      instructions: systemPrompt(shot),
      output_modalities: ['text'],
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          transcription: { model: this.settings.transcribeModel },
          turn_detection: { type: 'semantic_vad', eagerness: 'high', create_response: false, interrupt_response: false },
        },
      },
      tools: realtimeTools(),
      tool_choice: 'auto',
    };
  }

  async warm() {
    if (!this.settings.openaiKey) throw new Error('Add your OpenAI API key in Settings.');
    if (!this.socket) {
      this.socket = new RealtimeSocket({
        url: `${this.settings.realtimeUrl}?model=${encodeURIComponent(this.settings.realtimeModel)}`,
        key: this.settings.openaiKey,
      });
      this.socket.on('event', (ev) => this.onEvent(ev).catch((e) => this.ui.error(e.message)));
      this.socket.on('error', (e) => this.ui.error(`Realtime: ${e.message}`));
      this.socket.on('close', () => {
        this.images = [];
        this.responseActive = false;
        if (this.running) this.finish();
      });
    }
    await this.socket.open(this.session());
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => !this.running && this.socket && this.socket.close(), IDLE_CLOSE_MS);
  }

  warmVoice() {
    return this.warm();
  }

  begin() {
    if (!this.running) {
      this.running = true;
      this.steps = 0;
      this.controller = new AbortController();
      this.emit('busy', true);
    }
  }

  finish() {
    this.running = false;
    this.wantResponse = false;
    this.emit('busy', false);
  }

  async pushScreenshot(settle) {
    const shot = await capture.grab({ settle });
    const id = `img_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.socket.send({
      type: 'conversation.item.create',
      item: { id, type: 'message', role: 'user', content: [{ type: 'input_image', image_url: shot.dataUrl }] },
    });
    this.images.push(id);
    while (this.images.length > KEEP_IMAGES) {
      this.socket.send({ type: 'conversation.item.delete', item_id: this.images.shift() });
    }
  }

  respond() {
    if (this.responseActive) {
      this.wantResponse = true;
      return;
    }
    this.responseActive = true;
    this.steps++;
    this.text = '';
    this.ui.status({ kind: 'thinking' });
    this.socket.send({ type: 'response.create' });
  }

  // New instruction from the user: drop whatever is in flight and re-plan with it.
  interrupt() {
    if (this.responseActive || this.finishing) {
      if (this.responseActive) this.socket.send({ type: 'response.cancel' });
      this.controller.abort();
      this.controller = new AbortController();
      this.wantResponse = true;
      return true;
    }
    return false;
  }

  async sendText(text) {
    await this.warm();
    this.begin();
    this.ui.clearReply();
    this.socket.send({
      type: 'conversation.item.create',
      item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
    });
    if (!this.interrupt()) {
      await this.pushScreenshot(false);
      this.respond();
    }
  }

  audio(base64) {
    if (this.socket && this.socket.isOpen) this.socket.send({ type: 'input_audio_buffer.append', audio: base64 });
  }

  async onEvent(ev) {
    switch (ev.type) {
      case 'input_audio_buffer.speech_started':
        this.ui.listening(true);
        break;
      case 'input_audio_buffer.speech_stopped':
        this.ui.listening(false);
        break;
      case 'input_audio_buffer.committed':
        this.begin();
        this.ui.clearReply();
        if (!this.interrupt()) {
          await this.pushScreenshot(false);
          this.respond();
        }
        break;
      case 'conversation.item.input_audio_transcription.delta':
        this.ui.transcript(ev.delta || '', false);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        this.ui.transcript(ev.transcript || '', true);
        break;
      case 'response.output_text.delta':
      case 'response.text.delta':
        this.text += ev.delta || '';
        this.ui.reply(this.text);
        break;
      case 'response.output_item.done':
        if (ev.item && ev.item.type === 'function_call') this.runCall(ev.item);
        break;
      case 'response.done':
        await this.onResponseDone(ev.response || {});
        break;
      case 'error': {
        const code = ev.error && ev.error.code;
        if (code === 'response_cancel_not_active') break;
        this.ui.error((ev.error && ev.error.message) || 'Realtime error');
        if (this.responseActive && code !== 'conversation_already_has_active_response') {
          this.responseActive = false;
          this.finish();
        }
        break;
      }
    }
  }

  runCall(item) {
    const call = { id: item.call_id, result: 'interrupted by the user' };
    const signal = this.controller.signal;
    this.chain = this.chain.then(async () => {
      if (signal.aborted) return;
      call.result = await executeTool(item.name, item.arguments, { signal, ui: this.ui });
    });
    this.calls.push(call);
  }

  async onResponseDone(response) {
    this.responseActive = false;
    this.finishing = true;
    try {
      await this.afterResponse(response);
    } finally {
      this.finishing = false;
    }
  }

  async afterResponse(response) {
    const calls = this.calls;
    this.calls = [];
    if (calls.length) {
      await this.chain;
      for (const c of calls) {
        this.socket.send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: c.id, output: c.result } });
      }
    }
    if (response.status === 'failed') {
      const detail = response.status_details && response.status_details.error;
      this.ui.error((detail && detail.message) || 'Response failed');
      return this.finish();
    }
    if (!this.running) return;
    if (!calls.length && !this.wantResponse) return this.finish();
    this.wantResponse = false;
    if (this.steps >= this.settings.maxSteps) {
      this.ui.status({ kind: 'stepLimit' });
      return this.finish();
    }
    await this.pushScreenshot(calls.length > 0);
    this.respond();
  }

  stop() {
    this.controller.abort();
    if (this.responseActive && this.socket) this.socket.send({ type: 'response.cancel' });
    this.calls = [];
    this.finish();
  }

  dispose() {
    this.stop();
    clearTimeout(this.idleTimer);
    if (this.socket) this.socket.close();
    this.socket = null;
  }
}

// Speech-to-text only, used to drive the Chat engine by voice.
class Transcriber extends EventEmitter {
  constructor(settings) {
    super();
    this.settings = settings;
    this.socket = null;
  }

  async warm() {
    if (!this.settings.openaiKey) throw new Error('Voice needs an OpenAI API key in Settings.');
    if (!this.socket) {
      this.socket = new RealtimeSocket({ url: `${this.settings.realtimeUrl}?intent=transcription`, key: this.settings.openaiKey });
      this.socket.on('event', (ev) => {
        if (ev.type === 'input_audio_buffer.speech_started') this.emit('listening', true);
        if (ev.type === 'input_audio_buffer.speech_stopped') this.emit('listening', false);
        if (ev.type === 'conversation.item.input_audio_transcription.delta') this.emit('partial', ev.delta || '');
        if (ev.type === 'conversation.item.input_audio_transcription.completed') this.emit('final', ev.transcript || '');
        if (ev.type === 'error') this.emit('error', new Error((ev.error && ev.error.message) || 'transcription error'));
      });
      this.socket.on('error', (e) => this.emit('error', e));
    }
    await this.socket.open({
      type: 'transcription',
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          transcription: { model: this.settings.transcribeModel },
          turn_detection: { type: 'server_vad', silence_duration_ms: 350, prefix_padding_ms: 200 },
        },
      },
    });
  }

  audio(base64) {
    if (this.socket && this.socket.isOpen) this.socket.send({ type: 'input_audio_buffer.append', audio: base64 });
  }

  dispose() {
    if (this.socket) this.socket.close();
    this.socket = null;
  }
}

module.exports = { RealtimeEngine, Transcriber };
