/**
 * 系统托盘：托盘图标、右键菜单（播放控制 / 迷你播放器 / 桌面歌词子菜单 / 退出）。
 * 菜单内容依赖播放状态与桌面歌词配置，任何一项变化时调用 updateMenu() 重建。
 */
const fs = require('fs');
const path = require('path');

function createTrayController(deps) {
  const { app, Tray, Menu, nativeImage, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  let tray = null;
  let playbackState = { playing: false, title: '', artist: '' };

  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };

  const buildContextMenu = () => {
    const playing = Boolean(playbackState && playbackState.playing);
    const nowPlaying = playbackState && playbackState.title ? `${playbackState.title}${playbackState.artist ? ' - ' + playbackState.artist : ''}` : '未在播放';
    const lyricConfig = deps.lyrics.getConfig();
    return Menu.buildFromTemplate([
      { label: `Motify · ${nowPlaying}`.slice(0, 64), enabled: false },
      { type: 'separator' },
      { label: playing ? '暂停' : '播放', click: () => sendToMain('tray:command', 'toggle-play') },
      { label: '上一首', click: () => sendToMain('tray:command', 'prev') },
      { label: '下一首', click: () => sendToMain('tray:command', 'next') },
      { type: 'separator' },
      { label: '显示主界面', click: () => deps.showMainWindow() },
      { label: '迷你播放器', click: () => deps.createMiniWindow() },
      {
        label: '桌面歌词',
        submenu: [
          {
            label: deps.lyrics.isOpen() ? '关闭桌面歌词' : '开启桌面歌词',
            click: () => deps.lyrics.toggle(),
          },
          { type: 'separator' },
          {
            label: '锁定位置',
            type: 'checkbox',
            checked: Boolean(lyricConfig.locked),
            click: (item) => deps.lyrics.applyConfig({ locked: item.checked }),
          },
          {
            label: '鼠标穿透',
            type: 'checkbox',
            checked: Boolean(lyricConfig.mouseThrough),
            click: (item) => deps.lyrics.applyConfig({ mouseThrough: item.checked }),
          },
          { type: 'separator' },
          {
            label: '单行',
            type: 'radio',
            checked: lyricConfig.mode === 'single',
            click: () => deps.lyrics.applyConfig({ mode: 'single' }),
          },
          {
            label: '双行',
            type: 'radio',
            checked: lyricConfig.mode === 'double',
            click: () => deps.lyrics.applyConfig({ mode: 'double' }),
          },
        ],
      },
      {
        label: '退出 Motify',
        click: () => {
          deps.setIsQuitting(true);
          app.quit();
        },
      },
    ]);
  };

  function createTray() {
    if (tray) return tray;
    try {
      const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png');
      let img = nativeImage.createFromPath(iconFile);
      if (img.isEmpty()) return null;
      img = img.resize({ width: 20, height: 20, quality: 'best' });
      tray = new Tray(img);
      tray.setToolTip('Motify');
      tray.on('click', () => {
        deps.showMainWindow();
      });
      updateMenu();
      logger.info('tray', 'tray created');
    } catch (e) {
      logger.warn('tray', 'create tray failed', { error: e && e.message ? e.message : String(e) });
      tray = null;
    }
    return tray;
  }

  function updateMenu() {
    if (!tray || tray.isDestroyed()) return;
    const playing = Boolean(playbackState && playbackState.playing);
    const nowPlaying = playbackState && playbackState.title ? `${playbackState.title}${playbackState.artist ? ' - ' + playbackState.artist : ''}` : '未在播放';
    try {
      tray.setContextMenu(buildContextMenu());
      tray.setToolTip(playing ? `Motify · 正在播放：${nowPlaying}`.slice(0, 100) : 'Motify');
    } catch (e) {
      /* ignore */
    }
  }

  function setPlaybackState(state) {
    const st = state || {};
    playbackState = {
      playing: Boolean(st.playing),
      title: st.title ? String(st.title) : '',
      artist: st.artist ? String(st.artist) : '',
    };
    updateMenu();
  }

  const hasTray = () => Boolean(tray && !tray.isDestroyed());

  /** 首次最小化到托盘时弹一次系统气泡提示 */
  function showBalloon() {
    if (!tray || tray.isDestroyed()) return;
    try {
      const iconFile = path.join(__dirname, '..', '..', 'build', 'icon.png');
      tray.displayBalloon({
        icon: fs.existsSync(iconFile) ? nativeImage.createFromPath(iconFile) : undefined,
        iconType: 'info',
        title: 'Motify 仍在后台运行',
        content: '主窗口已最小化到系统托盘，右键托盘图标可以退出。',
      });
    } catch (e) {
      /* ignore */
    }
  }

  function destroy() {
    try {
      if (tray && !tray.isDestroyed()) tray.destroy();
    } catch (e) {
      /* ignore */
    }
    tray = null;
  }

  return { createTray, updateMenu, hasTray, showBalloon, destroy, setPlaybackState };
}

module.exports = { createTrayController };
