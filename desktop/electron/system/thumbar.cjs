/**
 * Windows 任务栏集成：
 * - 任务栏缩略图按钮（上一首 / 播放暂停 / 下一首 / 喜欢），随 player:state 更新
 * - 跳转列表任务（播放暂停 / 下一首 / 喜欢当前歌曲）与对应的 --motify-cmd 启动参数解析
 */
const fs = require('fs');
const path = require('path');

function createThumbarController(deps) {
  const { app, ipcMain, nativeImage, logger } = deps;
  const getMainWindow = deps.getMainWindow;
  const sendToMain = (channel, ...args) => {
    const w = getMainWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.webContents.send(channel, ...args);
    } catch (e) {
      /* ignore */
    }
  };
let playerThumbState = { hasTrack: false, playing: false, liked: false };
let thumbIcons = null;
function getThumbIcons() {
  if (thumbIcons) return thumbIcons;
  const load = (name) => {
    try {
      const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', name));
      return img && !img.isEmpty() ? img : null;
    } catch (e) {
      return null;
    }
  };
  thumbIcons = {
    prev: load('thumb-prev.png'),
    next: load('thumb-next.png'),
    play: load('thumb-play.png'),
    pause: load('thumb-pause.png'),
    like: load('thumb-like.png'),
  };
  return thumbIcons;
}
function sendPlayerCommand(command) {
  sendToMain('player:command', command);
}
function updateThumbar() {
  const win = getMainWindow();
  if (process.platform !== 'win32' || !win || win.isDestroyed()) return;
  const icons = getThumbIcons();
  try {
    if (!playerThumbState.hasTrack) {
      win.setThumbarButtons([]);
      return;
    }
    const buttons = [
      { tooltip: '上一首', icon: icons.prev, click: () => sendPlayerCommand('prev') },
      {
        tooltip: playerThumbState.playing ? '暂停' : '播放',
        icon: playerThumbState.playing ? icons.pause : icons.play,
        click: () => sendPlayerCommand('toggle-play'),
      },
      { tooltip: '下一首', icon: icons.next, click: () => sendPlayerCommand('next') },
      {
        tooltip: playerThumbState.liked ? '取消喜欢' : '喜欢',
        icon: icons.like,
        click: () => sendPlayerCommand('toggle-like'),
      },
    ].filter((b) => b && b.icon);
    win.setThumbarButtons(buttons);
  } catch (e) {
    logger.warn('main', 'setThumbarButtons failed', { error: e && e.message ? e.message : String(e) });
  }
}
ipcMain.on('player:state', (_event, state) => {
  if (!state || typeof state !== 'object') return;
  playerThumbState = {
    hasTrack: Boolean(state.hasTrack),
    playing: Boolean(state.playing),
    liked: Boolean(state.liked),
  };
  updateThumbar();
});

function setupJumpList() {
  if (process.platform !== 'win32') return;
  try {
    const iconPath = path.join(__dirname, '..', '..', 'build', 'icon.ico');
    const icon = fs.existsSync(iconPath) ? iconPath : process.execPath;
    app.setJumpList([
      {
        type: 'tasks',
        items: [
          {
            type: 'task',
            program: process.execPath,
            args: '--motify-cmd=toggle-play',
            title: '播放 / 暂停',
            description: '切换当前播放状态',
            iconPath: icon,
            iconIndex: 0,
          },
          {
            type: 'task',
            program: process.execPath,
            args: '--motify-cmd=next',
            title: '下一首',
            description: '切到下一首歌曲',
            iconPath: icon,
            iconIndex: 0,
          },
          {
            type: 'task',
            program: process.execPath,
            args: '--motify-cmd=toggle-like',
            title: '喜欢当前歌曲',
            description: '把正在播放的歌曲加入「我喜欢」',
            iconPath: icon,
            iconIndex: 0,
          },
        ],
      },
    ]);
  } catch (e) {
    logger.warn('main', 'setJumpList failed', { error: e && e.message ? e.message : String(e) });
  }
}

function startupPlayerCommand(argv) {
  const hit = (argv || []).find((a) => typeof a === 'string' && a.startsWith('--motify-cmd='));
  if (!hit) return '';
  const cmd = hit.slice('--motify-cmd='.length);
  return ['toggle-play', 'next', 'prev', 'toggle-like'].includes(cmd) ? cmd : '';
}

  return { setupJumpList, startupPlayerCommand, updateThumbar };
}

module.exports = { createThumbarController };
