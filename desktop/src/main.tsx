import React, { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { installGlobalLogging } from './services/logger';
import './index.css';

// 按窗口类型懒加载各自入口：歌词 / 迷你 / 任务栏小窗不再下载主界面整包
const App = lazy(() => import('./App'));
const DesktopLyrics = lazy(() => import('./components/DesktopLyrics').then((m) => ({ default: m.DesktopLyrics })));
const MiniPlayer = lazy(() => import('./components/MiniPlayer').then((m) => ({ default: m.MiniPlayer })));
const TaskbarLyrics = lazy(() => import('./components/TaskbarLyrics').then((m) => ({ default: m.TaskbarLyrics })));

installGlobalLogging();

const winParam = new URLSearchParams(window.location.search).get('win');
const isLyricsWindow = winParam === 'lyrics';
const isMiniWindow = winParam === 'mini';
const isTaskbarWindow = winParam === 'taskbar';
if (isLyricsWindow) document.documentElement.classList.add('is-lyrics-window');
if (isMiniWindow) document.documentElement.classList.add('is-mini-window');
if (isTaskbarWindow) document.documentElement.classList.add('is-taskbar-window');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary
      scope={isLyricsWindow ? 'desktop-lyrics' : isMiniWindow ? 'mini-player' : isTaskbarWindow ? 'taskbar-lyrics' : 'app-root'}
      variant="root"
      title="应用遇到了一点问题"
    >
      <Suspense fallback={null}>
        {isLyricsWindow ? (
          <DesktopLyrics />
        ) : isMiniWindow ? (
          <MiniPlayer />
        ) : isTaskbarWindow ? (
          <TaskbarLyrics />
        ) : (
          <App />
        )}
      </Suspense>
    </ErrorBoundary>
  </React.StrictMode>
);
