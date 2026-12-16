const { contextBridge, ipcRenderer } = require('electron');

const allowed = (channel) => /^(capture|bar|overlay|settings|agent|audio):/.test(channel);

contextBridge.exposeInMainWorld('sky', {
  platform: process.platform,
  send: (channel, ...args) => allowed(channel) && ipcRenderer.send(channel, ...args),
  invoke: (channel, ...args) => (allowed(channel) ? ipcRenderer.invoke(channel, ...args) : Promise.reject(new Error('blocked'))),
  on: (channel, fn) => {
    if (!allowed(channel)) return () => {};
    const handler = (_e, ...args) => fn(...args);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
