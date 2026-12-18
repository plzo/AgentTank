'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('arenaDesktop', Object.freeze({
  listBots: () => ipcRenderer.invoke('arena:list-bots'),
  openBotFolder: () => ipcRenderer.invoke('arena:open-bot-folder'),
  getVersion: () => ipcRenderer.invoke('arena:get-version'),
}));
