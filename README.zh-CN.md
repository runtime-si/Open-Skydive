<p align="center"><img src="assets/icon.png" width="96" alt="Runtime Skydive"></p>

# Runtime Skydive

[English](README.md)

屏幕顶部的一个小条。打字或者直接说话告诉它要做什么，它就在你电脑上动手：点、输入、滚动、开应用，你在旁边看着。你想自己来的时候，它也可以只在屏幕上指给你看、画给你看。

这是 [Runtime](https://github.com/runtime-si) 做的开源版 Skydive（参考 OpenAI 的同名功能），支持 macOS 和 Windows，用你自己的 API key，不绑定某一家模型。和 OpenAI 没有关系。

## 下载

去 [Releases](https://github.com/runtime-si/Open-Skydive/releases) 下最新版：

- macOS（M 系列和 Intel 都行）：`.dmg`
- Windows：安装版 `.exe` 或免安装版 `.exe`

目前没有签名。macOS 如果提示"已损坏"或打不开，执行一次 `xattr -cr "/Applications/Runtime Skydive.app"`。Windows 弹 SmartScreen 时点"更多信息"再点"仍要运行"。

## 第一次用

1. 打开应用，会弹出设置窗口。
2. 填 OpenAI API key，或者把引擎切到任意 OpenAI 兼容接口。
3. macOS 上给"屏幕录制"和"辅助功能"权限，然后退出重开。麦克风只有语音才需要。

## 怎么用

- `Alt+Space`（Mac 上是 Option+Space）呼出/收起，设置里能改。
- 打字回车，或者点麦克风直接说。它干活的时候你可以继续说话纠正它。
- 你一动鼠标它就停，鼠标放着不动一秒它接着干。
- 快速按两下 `Esc` 或点停止按钮取消。
- 拖动左边的 logo 可以把它放到左上角或右上角。

## 为什么快

一般的 computer use 是：截图，等模型整段回完，点一下，sleep，再来。每一步都要好几秒。这里能省的等待都省了：

- Realtime 引擎只用一条一直开着的 WebSocket。声音直接以音频流进模型，不用先转文字再发，话说到一半它就能开始动。
- 小条一出现就把连接和屏幕流建好，不是等你按回车才建。
- 截图从一直在跑的屏幕视频流里取最新一帧，大约 5 ms，正常抓屏要 100 ms 以上。
- 每个工具调用的参数一流完就执行，不等整段回复结束。提示词要求模型一次给多个动作（点、输入、回车），一个来回能做很多事。
- 动作做完不是固定等一段时间，而是看屏幕画面不再变化了就继续。
- 文字用粘贴，不是一个键一个键敲。上下文里只保留最近两张截图。

光快不够，还得点得准。模型直接从截图上读像素坐标很不准，我们测下来 `gpt-realtime` 平均偏 250 像素左右。所以截图上会叠一层淡淡的带数字的网格，让模型用 0～1000 的坐标回答，而不是像素。这样 `gpt-realtime` 和 `gpt-4.1` 的平均误差都降到了 20 像素左右。

## 模型

Realtime（默认）：OpenAI `gpt-realtime`，最快，自带语音。

Chat：任何 OpenAI 兼容的 `/chat/completions`，模型要支持图片和工具调用。OpenAI、OpenRouter（Claude、Gemini 等）、vLLM、Ollama 都行。另外填了 OpenAI key 的话语音也能用（只用来转文字）。

## 从源码跑

需要 Node 22。

```sh
git clone https://github.com/runtime-si/Open-Skydive.git
cd Open-Skydive
npm install
npm start
```

`npm run dist:mac` / `npm run dist:win` 打包到 `dist/`。

CI 每次 push 都会打两个平台的包，推 `v*` tag 会自动发 Release。

## 参与

欢迎提 issue 和 PR，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

MIT
