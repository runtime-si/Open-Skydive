const actions = require('./actions');

async function executeTool(name, rawArgs, { signal, ui }) {
  let args;
  try {
    args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {};
  } catch {
    return 'error: arguments were not valid JSON';
  }
  if (name === 'computer') return actions.run(Array.isArray(args.actions) ? args.actions : [args], { signal, ui });
  if (name === 'annotate') {
    ui.annotate(args);
    return 'shown on screen';
  }
  return `error: unknown tool ${name}`;
}

module.exports = { executeTool };
