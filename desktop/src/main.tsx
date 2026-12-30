import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { DesktopLyrics } from './components/DesktopLyrics';
import { MiniPlayer } from './components/MiniPlayer';
import { TaskbarLyrics } from './components/TaskbarLyrics';
import { installGlobalLogging } from './services/logger';
import './index.css';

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
    {isLyricsWindow ? (
      <DesktopLyrics />
    ) : isMiniWindow ? (
      <MiniPlayer />
    ) : isTaskbarWindow ? (
      <TaskbarLyrics />
    ) : (
      <App />
    )}
  </React.StrictMode>
);
