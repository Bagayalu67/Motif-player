const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('captchaAPI', {
  submit: (payload) => ipcRenderer.send('kg:captcha-result', payload),
  cancel: () => ipcRenderer.send('kg:captcha-result', { ret: -1, error: '已取消安全验证' }),
});
