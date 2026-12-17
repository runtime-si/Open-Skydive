// Any OpenAI-compatible Chat Completions endpoint (OpenAI, OpenRouter, vLLM, Ollama...).
// On api.openai.com the Responses API is used instead, since newer reasoning models only
// accept function tools there. Either way the output is streamed and each tool call is
// executed as soon as its arguments are complete, while the model writes the next one.
const EventEmitter = require('events');
const capture = require('./capture');
const { systemPrompt, chatTools, realtimeTools } = require('./prompt');
const { executeTool } = require('./tools');
const { Transcriber } = require('./realtime');

const KEEP_IMAGES = 2;
const FORGET_AFTER_MS = 3 * 60 * 1000;

class ChatEngine extends EventEmitter {
  constructor(settings, ui) {
    super();
    this.settings = settings;
    this.ui = ui;
    this.messages = [];
    this.inbox = [];
    this.running = false;
    this.turn = null;
    this.stopped = false;
    this.lastActive = 0;
    this.transcriber = null;
  }

  async warm() {
    if (!this.settings.chatApiKey && !/localhost|127\.0\.0\.1/.test(this.settings.chatBaseUrl)) {
      throw new Error('Add an API key for the chat model in Settings.');
    }
  }

  async warmVoice() {
    if (!this.transcriber) {
      this.transcriber = new Transcriber(this.settings);
      this.transcriber.on('listening', (v) => this.ui.listening(v));
      this.transcriber.on('partial', (t) => this.ui.transcript(t, false));
      this.transcriber.on('final', (t) => {
        this.ui.transcript(t, true);
        if (t.trim()) this.sendText(t.trim());
      });
      this.transcriber.on('error', (e) => this.ui.error(e.message));
    }
    await this.transcriber.warm();
  }

  audio(base64) {
    if (this.transcriber) this.transcriber.audio(base64);
  }

  async sendText(text) {
    await this.warm();
    this.inbox.push(text);
    if (this.running) {
      if (this.turn) this.turn.abort();
      return;
    }
    this.loop().catch((e) => {
      this.ui.error(e.message);
      this.finish();
    });
  }

  finish() {
    this.running = false;
    this.lastActive = Date.now();
    this.emit('busy', false);
  }

  useResponses() {
    const api = this.settings.chatApi || 'auto';
    return api === 'responses' || (api === 'auto' && /api\.openai\.com/.test(this.settings.chatBaseUrl));
  }

  prune() {
    let seen = 0;
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.role !== 'user' || !Array.isArray(m.content)) continue;
      m.content = m.content.map((part) => {
        if (part.type !== 'image_url' && part.type !== 'input_image') return part;
        if (++seen <= KEEP_IMAGES) return part;
        return { type: part.type === 'input_image' ? 'input_text' : 'text', text: '(older screenshot removed)' };
      });
    }
  }

  async loop() {
    this.running = true;
    this.stopped = false;
    this.emit('busy', true);
    this.ui.clearReply();
    const api = this.useResponses() ? 'responses' : 'chat';
    if (Date.now() - this.lastActive > FORGET_AFTER_MS || api !== this.api) this.messages = [];
    this.api = api;

    for (let step = 0; step < this.settings.maxSteps; step++) {
      if (this.stopped) break;
      const responses = this.useResponses();
      const shot = await capture.grab({ settle: step > 0 });
      const content = [];
      const texts = this.inbox.splice(0);
      if (responses) {
        if (texts.length) content.push({ type: 'input_text', text: texts.join('\n') });
        content.push({ type: 'input_image', image_url: shot.dataUrl });
      } else {
        if (texts.length) content.push({ type: 'text', text: texts.join('\n') });
        content.push({ type: 'image_url', image_url: { url: shot.dataUrl } });
      }
      this.messages.push({ role: 'user', content });
      this.prune();

      this.turn = new AbortController();
      this.ui.status({ kind: 'thinking' });
      const { text, calls, items } = await (responses ? this.streamResponses : this.stream).call(this, shot, this.turn.signal);
      if (this.stopped) break;

      const finished = calls.filter((c) => c.result !== undefined);
      if (responses) {
        const done = new Set(finished.map((c) => c.id));
        this.messages.push(...items.filter((it) => it.type !== 'function_call' || done.has(it.call_id)));
        for (const c of finished) this.messages.push({ type: 'function_call_output', call_id: c.id, output: c.result });
      } else {
        const assistant = { role: 'assistant', content: text || null };
        if (finished.length) {
          assistant.tool_calls = finished.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } }));
        }
        if (assistant.content || assistant.tool_calls) this.messages.push(assistant);
        for (const c of finished) this.messages.push({ role: 'tool', tool_call_id: c.id, content: c.result });
      }

      if (!calls.length && !this.inbox.length) return this.finish();
    }
    if (!this.stopped) this.ui.status({ kind: 'stepLimit' });
    this.finish();
  }

  async stream(shot, signal) {
    const calls = [];
    let text = '';
    let chain = Promise.resolve();
    const start = (c) => {
      if (!c || c.started) return;
      c.started = true;
      chain = chain.then(async () => {
        if (signal.aborted) return;
        c.result = await executeTool(c.name, c.arguments, { signal, ui: this.ui });
      });
    };

    try {
      const res = await fetch(`${this.settings.chatBaseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(this.settings.chatApiKey ? { Authorization: `Bearer ${this.settings.chatApiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.settings.chatModel,
          stream: true,
          messages: [{ role: 'system', content: systemPrompt(shot) }, ...this.messages],
          tools: chatTools(),
        }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);

      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          let json;
          try {
            json = JSON.parse(data);
          } catch {
            continue;
          }
          const delta = json.choices && json.choices[0] && json.choices[0].delta;
          if (!delta) continue;
          if (delta.content) {
            text += delta.content;
            this.ui.reply(text);
          }
          for (const tc of delta.tool_calls || []) {
            const i = tc.index ?? calls.length;
            if (!calls[i]) {
              calls.slice(0, i).forEach(start);
              calls[i] = { id: tc.id || `call_${i}`, name: '', arguments: '' };
            }
            if (tc.id) calls[i].id = tc.id;
            if (tc.function && tc.function.name) calls[i].name += tc.function.name;
            if (tc.function && tc.function.arguments) calls[i].arguments += tc.function.arguments;
          }
        }
      }
      calls.forEach(start);
    } catch (e) {
      if (!signal.aborted) throw e;
    }
    await chain;
    return { text, calls: calls.filter(Boolean) };
  }

  async streamResponses(shot, signal) {
    const calls = [];
    const items = [];
    let text = '';
    let chain = Promise.resolve();
    const run = (c) => {
      chain = chain.then(async () => {
        if (signal.aborted) return;
        c.result = await executeTool(c.name, c.arguments, { signal, ui: this.ui });
      });
    };

    try {
      const reasons = /^(gpt-[5-9]|o\d)/.test(this.settings.chatModel);
      const effort = reasons && this.settings.chatReasoningEffort;
      const res = await fetch(`${this.settings.chatBaseUrl.replace(/\/$/, '')}/responses`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.settings.chatApiKey}` },
        body: JSON.stringify({
          model: this.settings.chatModel,
          stream: true,
          store: false,
          instructions: systemPrompt(shot),
          input: this.messages,
          tools: realtimeTools(),
          include: ['reasoning.encrypted_content'],
          ...(effort ? { reasoning: { effort } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);

      const decoder = new TextDecoder();
      let buf = '';
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          let ev;
          try {
            ev = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          if (ev.type === 'response.output_text.delta') {
            text += ev.delta;
            this.ui.reply(text);
          } else if (ev.type === 'response.output_item.done' && ev.item) {
            let item = ev.item;
            if (item.type !== 'reasoning') {
              const { id: _id, status: _status, ...rest } = item;
              item = rest;
            }
            items.push(item);
            if (item.type === 'function_call') {
              const c = { id: item.call_id, name: item.name, arguments: item.arguments };
              calls.push(c);
              run(c);
            }
          } else if (ev.type === 'response.failed' || ev.type === 'error') {
            const err = (ev.response && ev.response.error) || ev.error || ev;
            throw new Error(err.message || JSON.stringify(err).slice(0, 300));
          }
        }
      }
    } catch (e) {
      if (!signal.aborted) throw e;
    }
    await chain;
    return { text, calls, items };
  }

  stop() {
    this.stopped = true;
    this.inbox = [];
    if (this.turn) this.turn.abort();
  }

  dispose() {
    this.stop();
    if (this.transcriber) this.transcriber.dispose();
  }
}

module.exports = { ChatEngine };
