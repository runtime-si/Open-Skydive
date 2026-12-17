// UI strings and small formatting helpers shared by the renderer pages.
(() => {
  const mac = window.sky && window.sky.platform === 'darwin';

  const t = {
    placeholder: 'What should I do?',
    suggestions: ['Turn on dark mode', 'Open a new browser tab and search for the weather', 'Where is Wi-Fi in settings?'],
    you: 'You',
    thinking: 'Thinking',
    listening: 'Listening…',
    hearing: 'Go ahead, I’m listening',
    micStart: 'Talk',
    micStop: 'Stop listening',
    stop: 'Stop',
    settings: 'Settings',
    hide: 'Hide',
    busyHint: 'Esc twice to stop · move the mouse to take over',
    idleHint: (k) => `${k} to show or hide · click the mic to talk instead`,
    paused: 'You have control. I’ll continue when you stop.',
    resuming: 'Continuing',
    stopped: 'Stopped',
    escAgain: 'Press Esc again to stop',
    focusHint: 'Click here to add more',
    stepLimit: 'I stopped because the task took too many steps.',
    act: {
      click: 'Clicking',
      double_click: 'Double-clicking',
      right_click: 'Right-clicking',
      move: 'Moving the pointer',
      drag: 'Dragging',
      scroll: 'Scrolling',
      type: 'Typing',
      key: 'Pressing',
      wait: 'Waiting for the screen',
      open: 'Opening',
    },
    openSettings: 'Open settings',
    errors: {
      key: 'Your API key isn’t working. Check it in Settings.',
      nokey: 'Add an API key in Settings to get started.',
      screen: 'I can’t see your screen. Allow screen recording in Settings.',
      mic: 'Microphone access is off. Turn it on in Settings.',
      network: 'Can’t reach the model. Check your internet connection.',
      quota: 'Your API account is out of credit or hit a rate limit.',
      model: 'That model isn’t available for your key. Pick another one in Settings.',
    },
    // settings
    title: 'Runtime Skydive',
    subtitle: 'Talk to your computer and watch it work.',
    setupTitle: 'Get started',
    step1: 'Allow access',
    step1Desc: 'So Skydive can see the screen and use the mouse and keyboard.',
    step2: 'Connect a model',
    step2Desc: 'Paste an OpenAI API key.',
    step3: 'Try it',
    step3Desc: (k) => `Press ${k} anywhere, then type or talk.`,
    tryNow: 'Try now',
    allDone: 'You’re all set. Skydive lives in the menu bar.',
    allDoneWin: 'You’re all set. Skydive lives in the system tray.',
    permScreen: 'Screen recording',
    permScreenDesc: 'to see what’s on screen',
    permAx: 'Accessibility',
    permAxDesc: 'to click and type for you',
    permMic: 'Microphone',
    permMicDesc: 'optional, for talking to it',
    allow: 'Allow',
    granted: 'Allowed',
    restartNeeded: 'macOS needs a restart of the app to apply this.',
    restart: 'Restart app',
    apiKey: 'OpenAI API key',
    getKey: 'Get a key',
    show: 'Show',
    hideKey: 'Hide',
    test: 'Test',
    testing: 'Testing…',
    testOk: 'Key works',
    general: 'General',
    shortcut: 'Shortcut to open Skydive',
    shortcutPress: 'Press the keys…',
    shortcutTaken: 'That shortcut is used by another app. Using ',
    shortcutChange: 'Change',
    advanced: 'Advanced',
    engine: 'Engine',
    engineRealtime: 'OpenAI Realtime — fastest, best for voice',
    engineChat: 'Other model (OpenAI-compatible)',
    baseUrl: 'API base URL',
    baseUrlHint: 'OpenRouter: https://openrouter.ai/api/v1 · Ollama: http://localhost:11434/v1',
    chatKey: 'API key for this endpoint',
    chatModel: 'Model (needs image and tool support)',
    realtimeModel: 'Realtime model',
    transcribeModel: 'Speech-to-text model',
    shotWidth: 'Screenshot width',
    shotWidthHint: 'Smaller is faster. 1280 works well.',
    maxSteps: 'Max steps per task',
    saved: 'Saved',
    source: 'Open source on GitHub',
  };

  // "Alt+Space" -> "⌥ Space" on Mac.
  t.formatHotkey = (accel) => {
    if (!accel) return '';
    if (!mac) return accel.replace(/CommandOrControl|CmdOrCtrl/g, 'Ctrl').replace(/\+/g, ' + ');
    const map = { Alt: '⌥', Option: '⌥', Control: '⌃', Ctrl: '⌃', Shift: '⇧', Command: '⌘', Cmd: '⌘', CommandOrControl: '⌘', CmdOrCtrl: '⌘', Super: '⌘' };
    return accel.split('+').map((p) => map[p] || p).join(' ');
  };

  t.error = (raw) => {
    const s = String(raw || '');
    const e = t.errors;
    if (/incorrect api key|invalid.*api key|401|unauthori[sz]ed/i.test(s)) return { text: e.key, settings: true };
    if (/add your openai api key|add an api key|needs an openai api key/i.test(s)) return { text: e.nokey, settings: true };
    if (/screen (source|stream|capture)|screen recording|no frame/i.test(s)) return { text: e.screen, settings: true };
    if (/microphone|notallowederror|permission denied/i.test(s)) return { text: e.mic, settings: true };
    if (/quota|insufficient|429|rate limit/i.test(s)) return { text: e.quota, settings: false };
    if (/model.*(not found|does not exist|not available)|404/i.test(s)) return { text: e.model, settings: true };
    if (/enotfound|econnrefused|etimedout|econnreset|fetch failed|network|unexpected server response|socket hang up/i.test(s)) {
      return { text: e.network, settings: false };
    }
    return { text: s, settings: false };
  };

  window.t = t;
})();
