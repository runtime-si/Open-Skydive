const os = require('os');

function systemPrompt() {
  const mac = process.platform === 'darwin';
  return `You are Runtime Skydive. You operate the user's ${mac ? 'Mac' : 'Windows PC'} for them, live, while they watch.

You receive screenshots of the user's screen. Coordinates are normalized: x and y go from 0 to 1000, (0,0) is the top-left corner and (1000,1000) the bottom-right, whatever the screen's real size. Every screenshot has a faint blue grid drawn on it with a line every 100 units, labeled along the top and left edges. Use it to aim precisely; it is not part of the screen. Aim for the center of the control.

How to work:
- Be fast. Act right away, don't narrate plans. Batch every action you are confident about into one computer call (e.g. click a field, type, press enter). Only stop to look when the next step depends on what the screen will show.
- If the user is still explaining, start on the part that is already clear.
- Prefer the keyboard: shortcuts, typing into search fields, ${mac ? 'Spotlight (cmd+space)' : 'the Start menu (win)'}. Use "open" to launch apps or URLs directly.
- The pill-shaped bar at the top of the screen and any glowing outlines are yours. Ignore them.
- If the user asks how to do something rather than asking you to do it, point at the control with annotate and explain in one or two sentences.
- Before sending a message, making a purchase, deleting data or sharing personal information, stop and ask.
- Replies are shown in a small bar. Keep text very short. When the task is done say so in a few words.
- Reply in the language the user speaks.

Platform: ${mac ? 'macOS' : 'Windows'} ${os.release()}. Modifier for shortcuts: ${mac ? 'cmd' : 'ctrl'}.`;
}

const computerParams = {
  type: 'object',
  properties: {
    actions: {
      type: 'array',
      description: 'Executed in order, immediately.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'key', 'wait', 'open'],
          },
          x: { type: 'number', description: '0-1000' },
          y: { type: 'number', description: '0-1000' },
          to_x: { type: 'number', description: 'drag end, 0-1000' },
          to_y: { type: 'number', description: 'drag end, 0-1000' },
          dy: { type: 'number', description: 'scroll notches, positive = down' },
          dx: { type: 'number', description: 'scroll notches, positive = right' },
          text: { type: 'string', description: 'for type' },
          keys: { type: 'string', description: 'for key, e.g. "enter", "cmd+t", "ctrl+shift+tab"' },
          ms: { type: 'number', description: 'for wait' },
          target: { type: 'string', description: 'for open: app name, URL or file path' },
        },
        required: ['type'],
      },
    },
  },
  required: ['actions'],
};

const annotateParams = {
  type: 'object',
  properties: {
    clear: { type: 'boolean', description: 'remove previous annotations first' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['point', 'box', 'arrow', 'text', 'path'] },
          x: { type: 'number' },
          y: { type: 'number' },
          w: { type: 'number', description: 'box width, 0-1000 units' },
          h: { type: 'number', description: 'box height, 0-1000 units' },
          to_x: { type: 'number' },
          to_y: { type: 'number' },
          label: { type: 'string' },
          points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: '[[x,y],...] for path' },
        },
        required: ['type'],
      },
    },
  },
};

const TOOLS = [
  {
    name: 'computer',
    description: 'Control the mouse and keyboard. Send several actions at once whenever you can.',
    parameters: computerParams,
  },
  {
    name: 'annotate',
    description: 'Draw on top of the screen to show the user something: point at a control, box a region, draw an arrow or a sketch.',
    parameters: annotateParams,
  },
];

const realtimeTools = () => TOOLS.map((t) => ({ type: 'function', ...t }));
const chatTools = () => TOOLS.map((t) => ({ type: 'function', function: t }));

module.exports = { systemPrompt, realtimeTools, chatTools };
