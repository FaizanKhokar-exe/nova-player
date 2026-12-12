import { contextBridge, ipcRenderer } from 'electron';
import { createRaagBridge } from './raag-bridge.js';

/**
 * This is the ENTIRE surface the renderer gets: `window.raag.invoke` and
 * `window.raag.subscribe`, both locked to the channel lists in @raag/shared.
 * No ipcRenderer object, no Node globals, no filesystem, no require.
 */
contextBridge.exposeInMainWorld(
  'raag',
  createRaagBridge({
    invoke: (channel, request) => ipcRenderer.invoke(channel, request),
    on: (channel, listener) => {
      ipcRenderer.on(channel, listener);
    },
    removeListener: (channel, listener) => {
      ipcRenderer.removeListener(channel, listener);
    },
  }),
);
