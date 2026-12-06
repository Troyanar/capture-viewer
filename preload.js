'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
const CHUNK = 8 * 1024 * 1024; // Clips bis ~1 GB: in Stücken übertragen, ein einzelnes invoke wäre zu groß

contextBridge.exposeInMainWorld('capture', {
  async saveFile(name, blob) {
    let path = '';
    for (let o = 0; o === 0 || o < blob.size; o += CHUNK)
      path = await inv('saveChunk', name, new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer()), o === 0);
    return path;
  },
  pickFolder: () => inv('pickFolder'),
  getFolder: () => inv('getFolder'),
  openFolder: () => inv('openFolder'),
  setAlwaysOnTop: on => inv('setAlwaysOnTop', on),
  isAlwaysOnTop: () => inv('isAlwaysOnTop'),
  setFullScreen: on => inv('setFullScreen', on),
  toggleFullScreen: () => inv('toggleFullScreen'),
  state: () => inv('state'),
});
