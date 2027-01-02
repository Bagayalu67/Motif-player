const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChanged: (callback) => {
    const listener = (_event, value) => callback(Boolean(value));
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },
  close: () => ipcRenderer.send('window:close'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  onFullscreenChanged: (callback) => {
    const listener = (_event, value) => callback(Boolean(value));
    ipcRenderer.on('window:fullscreen-changed', listener);
    return () => ipcRenderer.removeListener('window:fullscreen-changed', listener);
  },
  kgInvoke: (route, params = {}, cookie = {}) => ipcRenderer.invoke('kg:invoke', { route, params, cookie }),
  getDevice: () => ipcRenderer.invoke('kg:device'),
  kgStats: () => ipcRenderer.invoke('kg:stats'),
  kgClearCache: () => ipcRenderer.invoke('kg:clear-cache'),
  openCaptcha: (appid) => ipcRenderer.invoke('kg:captcha', { appid }),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  readText: () => ipcRenderer.invoke('clipboard:read'),
  copyImageToClipboard: (dataUrl) => ipcRenderer.invoke('clipboard:write-image', dataUrl),
  setUiScale: (scale) => ipcRenderer.invoke('window:set-ui-scale', scale),
  log: (level, scope, message, data) => ipcRenderer.send('log:write', { level, scope, message, data }),
  getLogInfo: () => ipcRenderer.invoke('log:info'),
  openLogDir: () => ipcRenderer.invoke('log:open-dir'),
  readLogs: (limit) => ipcRenderer.invoke('log:read', limit),
  toggleDesktopLyrics: () => ipcRenderer.invoke('lyrics-win:toggle'),
  getDesktopLyricsState: () => ipcRenderer.invoke('lyrics-win:get-state'),
  sendPlayerState: (state) => ipcRenderer.send('player:state', state),
  onPlayerCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('player:command', listener);
    return () => ipcRenderer.removeListener('player:command', listener);
  },
  sendLyricsState: (state) => ipcRenderer.send('lyrics-win:state', state),
  onLyricsState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('lyrics:state', listener);
    return () => ipcRenderer.removeListener('lyrics:state', listener);
  },
  sendLyricsCommand: (command) => ipcRenderer.send('lyrics-win:command', command),
  onLyricsCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('lyrics:command', listener);
    return () => ipcRenderer.removeListener('lyrics:command', listener);
  },
  onDesktopLyricsClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('lyrics:window-closed', listener);
    return () => ipcRenderer.removeListener('lyrics:window-closed', listener);
  },
  setDesktopLyricsIgnoreMouse: (ignore) => ipcRenderer.invoke('lyrics-win:set-ignore-mouse', ignore),
  getDesktopLyricsConfig: () => ipcRenderer.invoke('lyrics-win:get-config'),
  setDesktopLyricsConfig: (patch) => ipcRenderer.invoke('lyrics-win:set-config', patch || {}),
  onLyricsConfig: (callback) => {
    const listener = (_event, config) => callback(config);
    ipcRenderer.on('lyrics:config', listener);
    return () => ipcRenderer.removeListener('lyrics:config', listener);
  },
  toggleMiniPlayer: () => ipcRenderer.invoke('mini-win:toggle'),
  getMiniPlayerState: () => ipcRenderer.invoke('mini-win:get-state'),
  sendMiniState: (state) => ipcRenderer.send('mini-win:state', state),
  onMiniState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('mini:state', listener);
    return () => ipcRenderer.removeListener('mini:state', listener);
  },
  sendMiniCommand: (command) => ipcRenderer.send('mini-win:command', command),
  onMiniCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('mini:command', listener);
    return () => ipcRenderer.removeListener('mini:command', listener);
  },
  onMiniPlayerClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('mini:window-closed', listener);
    return () => ipcRenderer.removeListener('mini:window-closed', listener);
  },
  toggleTaskbarLyrics: () => ipcRenderer.invoke('taskbar-win:toggle'),
  getTaskbarLyricsState: () => ipcRenderer.invoke('taskbar-win:get-state'),
  sendTaskbarState: (state) => ipcRenderer.send('taskbar-win:state', state),
  onTaskbarState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('taskbar:state', listener);
    return () => ipcRenderer.removeListener('taskbar:state', listener);
  },
  sendTaskbarCommand: (command) => ipcRenderer.send('taskbar-win:command', command),
  onTaskbarCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('taskbar:command', listener);
    return () => ipcRenderer.removeListener('taskbar:command', listener);
  },
  onTaskbarLyricsClosed: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('taskbar:window-closed', listener);
    return () => ipcRenderer.removeListener('taskbar:window-closed', listener);
  },
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('app:set-minimize-to-tray', Boolean(enabled)),
  setGlobalMediaKeys: (enabled) => ipcRenderer.invoke('app:set-global-media-keys', Boolean(enabled)),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:set-always-on-top', Boolean(enabled)),
  setRememberWindowBounds: (enabled) => ipcRenderer.invoke('window:set-remember-bounds', Boolean(enabled)),
  onMediaKey: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('media-key', listener);
    return () => ipcRenderer.removeListener('media-key', listener);
  },
  onTrayCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on('tray:command', listener);
    return () => ipcRenderer.removeListener('tray:command', listener);
  },
  setPlaybackState: (state) => ipcRenderer.send('app:playback-state', state || {}),
  saveShareImage: (payload) => ipcRenderer.invoke('stats:save-share-image', payload),
  downloadSong: (payload) => ipcRenderer.invoke('download:song', payload),
  onDownloadProgress: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('download:progress', listener);
    return () => ipcRenderer.removeListener('download:progress', listener);
  },
  openDownloadFolder: (dir) => ipcRenderer.invoke('download:open-folder', dir),
  getDownloadFolder: (dir) => ipcRenderer.invoke('download:get-folder', dir),
  chooseDownloadFolder: (currentDir) => ipcRenderer.invoke('download:choose-folder', currentDir),
  showDownloadItem: (filePath) => ipcRenderer.invoke('download:show-item', filePath),
  scanLocalMusic: (payload) => ipcRenderer.invoke('localmusic:scan', payload),
  onLocalMusicChanged: (callback) => {
    const listener = (_event, payload) => callback(payload || {});
    ipcRenderer.on('localmusic:changed', listener);
    return () => ipcRenderer.removeListener('localmusic:changed', listener);
  },
  chooseLocalMusicFolder: () => ipcRenderer.invoke('localmusic:choose-folder'),
  pickCloudUploadFiles: () => ipcRenderer.invoke('cloud:pick-files'),
  uploadCloudFile: (payload) => ipcRenderer.invoke('cloud:upload-file', payload),
  onCloudUploadProgress: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('cloud:upload-progress', listener);
    return () => ipcRenderer.removeListener('cloud:upload-progress', listener);
  },
  vocalSeparate: (payload) => ipcRenderer.invoke('vocal:separate', payload),
  vocalCancel: (payload) => ipcRenderer.send('vocal:cancel', payload),
  vocalCacheGet: (payload) => ipcRenderer.invoke('vocal:cache-get', payload),
  vocalStatus: () => ipcRenderer.invoke('vocal:status'),
  onVocalProgress: (callback) => {
    const listener = (_event, info) => callback(info);
    ipcRenderer.on('vocal:progress', listener);
    return () => ipcRenderer.removeListener('vocal:progress', listener);
  },
});
