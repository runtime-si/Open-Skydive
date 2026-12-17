<p align="center"><img src="assets/icon.png" width="96" alt="Runtime Skydive"></p>

# Runtime Skydive

A bar at the top of your screen. Tell it what you want, by typing or talking, and it does it on your computer while you watch: clicking, typing, scrolling, opening apps. It can also point at things and draw on the screen when you'd rather do it yourself.

This is an open-source take on OpenAI's Skydive, built by [Runtime](https://github.com/runtime-si). It runs on macOS and Windows, works with your own API key, and isn't tied to one model provider. Not affiliated with OpenAI.

## Download

Grab the latest build from [Releases](https://github.com/runtime-si/Open-Skydive/releases):

- macOS (Apple Silicon and Intel): `.dmg`
- Windows: installer `.exe`, or the portable `.exe`

The builds aren't signed yet. On macOS, if it says the app is damaged or can't be opened, run `xattr -cr "/Applications/Runtime Skydive.app"` once. On Windows, click "More info", then "Run anyway" on the SmartScreen prompt.

## Setup

1. Open the app. The settings window shows up the first time.
2. Paste an OpenAI API key, or switch the engine to any OpenAI-compatible endpoint (see below).
3. On macOS, grant Screen Recording and Accessibility, then quit and reopen. Microphone is only needed for voice.

## Using it

- `Alt+Space` (Option+Space on Mac) shows or hides the bar. You can change it in settings.
- Type and press Enter, or click the mic and just talk. You can keep talking while it works to correct it.
- Move your mouse and it pauses; leave it alone for a second and it carries on.
- Press `Esc` twice quickly, or the stop button, to cancel.
- Drag the logo to put the bar in the top-left or top-right corner instead.

Ask "where's dark mode in here?" and it'll point at it. Say "turn it on" and it will.

## Why it's fast

Most computer-use agents take a screenshot, wait for the whole model response, run one click, sleep, and repeat. Each step costs a couple of seconds. This app tries to remove every wait it can:

- With the Realtime engine there is one WebSocket that stays open. Your voice goes straight into the model as audio, there's no separate speech-to-text round trip, and it can start acting on the first half of a sentence.
- The connection and the screen stream are opened when the bar appears, not when you hit Enter.
- Screenshots come from a live screen video stream that's always running, so grabbing one takes about 5 ms instead of 100+.
- Each tool call runs the moment its arguments finish streaming. The model is asked to send several actions per call (click, type, enter), so one round trip does a lot.
- After acting it doesn't sleep a fixed time. It watches the screen and moves on as soon as the pixels stop changing.
- Text is pasted rather than typed key by key. Only the last two screenshots are kept in context.

Speed is useless if it clicks the wrong thing. Models are bad at reading raw pixel coordinates off a screenshot: in our tests `gpt-realtime` was off by about 250 px on average. So screenshots get a faint labeled grid, and the model answers in a 0–1000 coordinate space instead of pixels. That helps every model, but the model still matters most. On a 1920×1080 System Settings screenshot, `gpt-6.3-astra` landed within a few pixels on most targets, while `gpt-4.1` and `gpt-realtime` were still off by around 100 px, enough to miss a sidebar row. If clicks keep landing next to things, switch to the Chat engine with `gpt-6.3-astra`.

## Models

Realtime (default): OpenAI `gpt-realtime` over the Realtime API. Fastest, and voice is built in.

Chat: defaults to `gpt-6.3-astra`, the most accurate clicker we've tried. On api.openai.com it talks to the Responses API (newer reasoning models only take tools there); anywhere else it uses `/chat/completions`, so OpenRouter (Claude, Gemini, etc.), vLLM and Ollama work too. Voice still works if you also give it an OpenAI key, which is used for transcription only.

## Building from source

Requires Node 22.

```sh
git clone https://github.com/runtime-si/Open-Skydive.git
cd Open-Skydive
npm install
npm start
```

`OPENAI_API_KEY` in the environment is picked up if no key is set in the app. `npm run dist:mac` / `npm run dist:win` build installers into `dist/`.

CI builds both platforms on every push and attaches them to a release when a `v*` tag is pushed.

Set `SKYDIVE_SHOW_IN_CAPTURE=1` if you want the bar and overlay to show up in screen recordings (they're hidden from screenshots by default so the model doesn't see them).

## How the code is laid out

```
src/main/main.js       windows, hotkey, tray, IPC
src/main/realtime.js   Realtime engine (WebSocket, audio, tool calls)
src/main/chat.js       Chat Completions engine (streaming tool calls)
src/main/prompt.js     system prompt and tool schemas
src/main/actions.js    runs actions, detects when you grab the mouse
src/main/input.js      mouse and keyboard (libnut)
src/main/capture.js    screen stream, coordinate mapping
src/renderer/          the bar, the overlay, settings, the capture page
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). Things that would help a lot right now: Linux support, an accessibility-tree mode so the model can click by element instead of by pixel, local model presets, and code signing.

## License

MIT
