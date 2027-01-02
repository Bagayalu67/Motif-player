import React, { useEffect, useRef, useState } from 'react';
import { useOverlaySpring } from '../motion/useOverlaySpring';
import icoApp from '../assets/icons/app.png';
import {
  AppWindow,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  FolderCog,
  FolderOpen,
  FolderSync,
  GripVertical,
  Heart,
  Keyboard,
  LayoutGrid,
  Lock,
  LogOut,
  Minus,
  MousePointerBan,
  Pin,
  QrCode,
  RotateCcw,
  Rows2,
  Rows3,
  ScrollText,
  DatabaseBackup,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { DesktopLyricsConfig, UserProfile } from '../types';
import { moveByGap } from '../utils/reorder';
import {
  AppSettings,
  DEFAULT_HOME_LAYOUT,
  DEFAULT_SETTINGS,
  exportAllData,
  HOME_MODULE_DEFS,
  HomeLayoutItem,
  importAllData,
} from '../services/storage';
import { Slider } from './Slider';
import { copyRecentLogs, getLogInfo, openLogFolder } from '../services/logger';

/** 滑块标题右侧的「恢复默认」小按钮：已是默认值时置灰不可点 */
const ResetBtn: React.FC<{ onClick: () => void; isDefault?: boolean; title?: string }> = ({
  onClick,
  isDefault = false,
  title = '恢复默认',
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={isDefault}
    title={isDefault ? '已是默认值' : title}
    className={`icon-btn w-[22px] h-[22px] shrink-0 transition-opacity ${
      isDefault ? 'opacity-25 cursor-default' : 'opacity-65 hover:opacity-100'
    }`}
  >
    <RotateCcw className="w-[12px] h-[12px]" />
  </button>
);

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChangeSettings: (next: AppSettings) => void;
  user: UserProfile | null;
  onOpenLogin: () => void;
  onLogout: () => void;
  onToast?: (text: string) => void;
  homeLayout: HomeLayoutItem[];
  onChangeHomeLayout: (next: HomeLayoutItem[]) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChangeSettings,
  user,
  onOpenLogin,
  onLogout,
  onToast,
  homeLayout,
  onChangeHomeLayout,
}) => {
  const [logDir, setLogDir] = useState('');
  const [downloadDir, setDownloadDir] = useState('');
  const [pickingDir, setPickingDir] = useState(false);
  const [view, setView] = useState<'main' | 'homeLayout'>('main');
  const [dragLayoutId, setDragLayoutId] = useState<string | null>(null);
  const [layoutDropIndex, setLayoutDropIndex] = useState<number | null>(null);
  const layoutListRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef(settings);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [dlConfig, setDlConfig] = useState<DesktopLyricsConfig>({ mode: 'double', locked: false, mouseThrough: false });
  const [apiStats, setApiStats] = useState<{
    uptimeMs: number;
    cacheEntries: number;
    inflight: number;
    routes: Array<{
      route: string;
      calls: number;
      failures: number;
      cacheHits: number;
      staleHits: number;
      avgMs: number;
      maxMs: number;
      lastError?: string;
    }>;
  } | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [cacheClearing, setCacheClearing] = useState(false);
  const loadApiStats = () => {
    const api = window.electronAPI;
    if (!api?.kgStats) return;
    setStatsLoading(true);
    api
      .kgStats()
      .then((res) => setApiStats(res || null))
      .catch(() => undefined)
      .finally(() => setStatsLoading(false));
  };

  useEffect(() => {
    if (!open) {
      setView('main');
      setDragLayoutId(null);
      setLayoutDropIndex(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    getLogInfo()
      .then((info) => setLogDir(info.dir || ''))
      .catch(() => undefined);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    loadApiStats();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    window.electronAPI
      ?.getDownloadFolder?.(settings.downloadDir || undefined)
      .then((dir) => setDownloadDir(dir || ''))
      .catch(() => undefined);
  }, [open, settings.downloadDir]);

  useEffect(() => {
    if (!open) return;
    let off: (() => void) | undefined;
    window.electronAPI
      ?.getDesktopLyricsConfig?.()
      .then((cfg) => {
        if (cfg) setDlConfig({ ...cfg });
      })
      .catch(() => undefined);
    off = window.electronAPI?.onLyricsConfig?.((cfg) => {
      if (cfg) setDlConfig({ ...cfg });
    });
    return () => {
      if (off) off();
    };
  }, [open]);

  const { mounted, closing, ref: panelRef } = useOverlaySpring(open, { preset: 'heavy', enterY: 8, origin: '50% 50%' });
  if (!mounted) return null;
  // 用 ref 持最新 settings，避免同一帧内连续改两项时后一次覆盖前一次（例如两个「恢复默认」连点）
  latestRef.current = settings;
  const update = (patch: Partial<AppSettings>) => {
    const next = { ...latestRef.current, ...patch };
    latestRef.current = next;
    onChangeSettings(next);
  };

  const updateDl = (patch: Partial<DesktopLyricsConfig>) => {
    setDlConfig((prev) => ({ ...prev, ...patch }));
    window.electronAPI
      ?.setDesktopLyricsConfig?.(patch)
      .then((cfg) => {
        if (cfg) setDlConfig({ ...cfg });
      })
      .catch(() => undefined);
  };

  // ----- 数据备份：歌单 / 收藏 / 设置一键导出与导入 -----
  const handleExportBackup = () => {
    try {
      const payload = exportAllData();
      const stamp = payload.exportedAt.slice(0, 10).replace(/-/g, '');
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Motify-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      onToast?.('已导出备份文件（歌单 / 收藏 / 设置，不含登录凭据）');
    } catch (e) {
      onToast?.(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const handleImportBackupFile = (file: File | null | undefined) => {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) {
      onToast?.('备份文件过大（超过 30 MB），已取消导入');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const res = importAllData(parsed);
        if (!res.ok) {
          onToast?.(`导入失败：${res.error || '文件内容无法识别'}`);
          return;
        }
        onToast?.(`已导入 ${res.imported} 项数据，正在重新加载…`);
        setTimeout(() => window.location.reload(), 600);
      } catch (e) {
        onToast?.(`导入失败：${e instanceof Error ? e.message : String(e)}`);
      }
    };
    reader.onerror = () => onToast?.('读取备份文件失败');
    reader.readAsText(file);
  };

  const layout: HomeLayoutItem[] =
    homeLayout && homeLayout.length ? homeLayout : DEFAULT_HOME_LAYOUT.map((m) => ({ ...m }));
  const visibleModuleCount = layout.filter((m) => m.visible).length;
  const moveLayoutItem = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= layout.length) return;
    const next = [...layout];
    [next[index], next[target]] = [next[target], next[index]];
    onChangeHomeLayout(next);
  };
  const toggleLayoutItem = (id: HomeLayoutItem['id']) => {
    onChangeHomeLayout(layout.map((m) => (m.id === id ? { ...m, visible: !m.visible } : m)));
  };
  /** 拖动中：按指针 Y 落在哪两行之间计算插入位置（0 = 第一行前，length = 最后一行后） */
  const handleLayoutDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!dragLayoutId) return;
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      /* ignore */
    }
    const rows = layoutListRef.current
      ? (Array.from(layoutListRef.current.querySelectorAll('[data-layout-row]')) as HTMLElement[])
      : [];
    let idx = rows.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        idx = i;
        break;
      }
    }
    setLayoutDropIndex((prev) => (prev === idx ? prev : idx));
  };
  const handleLayoutDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (dragLayoutId && layoutDropIndex !== null) {
      const from = layout.findIndex((m) => m.id === dragLayoutId);
      if (from >= 0) {
        const next = moveByGap(layout, from, layoutDropIndex);
        onChangeHomeLayout(next);
      }
    }
    setDragLayoutId(null);
    setLayoutDropIndex(null);
  };

  const chooseDownloadDir = async () => {
    if (pickingDir) return;
    setPickingDir(true);
    try {
      const res = await window.electronAPI?.chooseDownloadFolder?.(settings.downloadDir || undefined);
      if (res?.ok && res.path) {
        update({ downloadDir: res.path });
        setDownloadDir(res.path);
        onToast?.(`下载文件夹已更改为：${res.path}`);
      } else if (res && !res.canceled) {
        onToast?.(`选择下载文件夹失败：${res.error || '未知错误'}`);
      }
    } catch (e) {
      onToast?.('选择下载文件夹失败');
    } finally {
      setPickingDir(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className={`absolute inset-0 modal-scrim anim-fade${closing ? ' is-closing' : ''}`} onClick={() => !closing && onClose()} />
      <div ref={panelRef} className="lg lg-edge relative w-[540px] max-h-[86vh] overflow-hidden rounded-[32px] flex flex-col">
        <button onClick={onClose} className="icon-btn absolute top-5 right-5 z-20 w-8 h-8" title="关闭">
          <X className="w-[18px] h-[18px]" />
        </button>
        {/* 滚动放在内层：.lg::before / .lg-edge::after 的折射与描边伪元素只挂在不滚动的外壳上，
            否则内容滚动时伪元素会跟着滚走，底边圆角描边就会在面板中间露出一条白线 */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain p-7">
        {view === 'homeLayout' ? (
          <>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setView('main')}
                className="icon-btn w-9 h-9 rounded-full shrink-0"
                title="返回设置"
              >
                <ArrowLeft className="w-[18px] h-[18px]" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="text-[21px] font-extrabold tracking-[-0.02em]">主页布局</div>
                <div className="text-[12.5px] text-white/50 mt-0.5">自定义主页各模块的显示、隐藏与顺序</div>
              </div>
              <button
                type="button"
                onClick={() => onChangeHomeLayout(DEFAULT_HOME_LAYOUT.map((m) => ({ ...m })))}
                className="chip h-8 px-3 text-[12px] font-semibold shrink-0"
                title="恢复默认顺序并显示全部模块"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                恢复默认
              </button>
            </div>

            <div
              ref={layoutListRef}
              className="mt-6 flex flex-col gap-2"
              onDragOver={handleLayoutDragOver}
              onDrop={handleLayoutDrop}
            >
              {layout.map((item, idx) => {
                const def = HOME_MODULE_DEFS.find((m) => m.id === item.id);
                const dragging = dragLayoutId === item.id;
                return (
                  <div
                    key={item.id}
                    draggable
                    data-layout-row={item.id}
                    onDragStart={(e) => {
                      setDragLayoutId(item.id);
                      setLayoutDropIndex(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      try {
                        e.dataTransfer.setData('text/plain', item.id);
                      } catch (err) {
                        /* ignore */
                      }
                    }}
                    onDragEnd={() => {
                      setDragLayoutId(null);
                      setLayoutDropIndex(null);
                    }}
                    className={`group relative flex items-center gap-2 rounded-[16px] border px-2.5 py-2.5 transition cursor-grab active:cursor-grabbing select-none ${
                      dragging ? 'opacity-40' : ''
                    } ${
                      item.visible
                        ? 'bg-white/[0.06] border-white/10'
                        : 'bg-white/[0.025] border-white/[0.06]'
                    }`}
                    title="拖动调整顺序"
                  >
                    {/* 插入位置指示线：落在两行之间时显示 */}
                    {(dragLayoutId && layoutDropIndex === idx && !dragging) || (dragLayoutId && idx === layout.length - 1 && layoutDropIndex === layout.length) ? (
                      <div
                        className={`pointer-events-none absolute left-2 right-2 h-[3px] rounded-full bg-[#fa2d48] shadow-[0_0_10px_rgba(250,45,72,0.85)] ${
                          layoutDropIndex === idx ? '-top-[5.5px]' : '-bottom-[5.5px]'
                        }`}
                      >
                        <span className="absolute -left-1 -top-[2.5px] w-2 h-2 rounded-full bg-[#fa2d48]" />
                      </div>
                    ) : null}
                    <GripVertical className="w-4 h-4 text-white/30 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[13.5px] font-semibold truncate ${
                          item.visible ? 'text-white' : 'text-white/45'
                        }`}
                      >
                        {def?.label || item.id}
                      </div>
                      <div className="text-[11px] font-medium text-white/38 mt-0.5 truncate">{def?.desc}</div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveLayoutItem(idx, -1)}
                        disabled={idx === 0}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                        title="上移"
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLayoutItem(idx, 1)}
                        disabled={idx === layout.length - 1}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition"
                        title="下移"
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleLayoutItem(item.id)}
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition ${
                        item.visible
                          ? 'bg-[#fa2d48] text-white hover:brightness-110'
                          : 'bg-white/12 text-white/60 hover:bg-white/20 hover:text-white'
                      }`}
                      title={item.visible ? '隐藏该模块' : '显示该模块'}
                      aria-label={item.visible ? `隐藏${def?.label || item.id}` : `显示${def?.label || item.id}`}
                      aria-pressed={item.visible}
                    >
                      {item.visible ? (
                        <Minus className="w-4 h-4" strokeWidth={2.6} />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

          </>
        ) : (
          <>
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-[15px] bg-white/12 border border-white/15 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-white/90" />
          </div>
          <div>
            <div className="text-[21px] font-extrabold tracking-[-0.02em]">设置</div>
          </div>
        </div>

        {/* Dark mode：跟随系统 / 深色 / 浅色 */}
        <div className="mt-7">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">深色模式</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-4">
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { value: 'system', label: '跟随系统' },
                { value: 'dark', label: '深色' },
                { value: 'light', label: '浅色' },
              ].map((opt) => {
                const on = (settings.themeMode || 'system') === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => update({ themeMode: opt.value as AppSettings['themeMode'] })}
                    className={`h-9 rounded-[12px] text-[12.5px] font-semibold border transition ${
                      on
                        ? 'bg-white text-[#0a0a0c] border-white shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
                        : 'bg-white/[0.06] text-white/70 border-white/10 hover:bg-white/[0.12] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Glass appearance */}
        <div className="mt-7">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">界面材质</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex flex-col gap-4">
            <div>
              <div className="flex items-center justify-between text-[13.5px] font-semibold mb-2">
                <span>材质透光度</span>
                <span className="flex items-center gap-1.5">
                  <span className="text-white/45 tabular-nums text-[12.5px]">{Math.round(settings.glassIntensity * 100)}%</span>
                  <ResetBtn
                    onClick={() => update({ glassIntensity: DEFAULT_SETTINGS.glassIntensity })}
                    isDefault={Math.abs(settings.glassIntensity - DEFAULT_SETTINGS.glassIntensity) < 0.001}
                    title="恢复默认（50%）：面板半透明磨砂，透出背后的封面氛围色"
                  />
                </span>
              </div>
              <Slider
                value={settings.glassIntensity}
                max={1}
                onChange={(v) => update({ glassIntensity: Math.min(1, Math.max(0, v)) })}
                className="w-full h-5"
                ariaLabel="材质透光度"
              />
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-medium text-white/38">
                <span>更实（几乎不透）</span>
                <span className="text-white/55">默认 50%</span>
                <span>更透（磨砂更虚）</span>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[13.5px] font-semibold mb-2">
                <span>取色浓度</span>
                <span className="flex items-center gap-1.5">
                  <span className="text-white/45 tabular-nums text-[12.5px]">{Math.round(settings.backdropIntensity * 100)}%</span>
                  <ResetBtn
                    onClick={() => update({ backdropIntensity: DEFAULT_SETTINGS.backdropIntensity })}
                    isDefault={Math.abs(settings.backdropIntensity - DEFAULT_SETTINGS.backdropIntensity) < 0.001}
                    title="恢复默认（50%）：背景从封面取到的色彩浓淡"
                  />
                </span>
              </div>
              <Slider
                value={settings.backdropIntensity}
                max={1}
                onChange={(v) => update({ backdropIntensity: Math.min(1, Math.max(0, v)) })}
                className="w-full h-5"
                ariaLabel="取色浓度"
              />
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-medium text-white/38">
                <span>更淡（接近单色底）</span>
                <span className="text-white/55">默认 50%</span>
                <span>更浓（封面色彩更饱和）</span>
              </div>
            </div>
          </div>
        </div>

        {/* UI scale */}
        <div className="mt-7">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">界面缩放</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-4">
            <div>
              <div className="flex items-center justify-between text-[13.5px] font-semibold mb-2">
                <span>界面缩放比例</span>
                <span className="flex items-center gap-1.5">
                  <span className="text-white/45 tabular-nums text-[12.5px]" data-ui-scale-value>
                    {Math.round((settings.uiScale || 1) * 100)}%
                  </span>
                  <ResetBtn
                    onClick={() => update({ uiScale: 1 })}
                    isDefault={Math.abs((settings.uiScale || 1) - 1) < 0.001}
                    title="恢复默认（100%）"
                  />
                </span>
              </div>
              <Slider
                value={settings.uiScale || 1}
                min={0.8}
                max={1.25}
                onChange={(v) => {
                  const snapped = Math.round(v * 20) / 20;
                  update({ uiScale: Math.min(1.25, Math.max(0.8, snapped)) });
                }}
                className="w-full h-5"
                ariaLabel="界面缩放比例"
              />
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-medium text-white/38">
                <span>80%（更紧凑）</span>
                <span className="text-white/55">默认 100%</span>
                <span>125%（更大）</span>
              </div>
              <div className="mt-3 grid grid-cols-5 gap-1.5">
                {[80, 90, 100, 110, 125].map((pct) => {
                  const on = Math.abs((settings.uiScale || 1) * 100 - pct) < 0.5;
                  return (
                    <button
                      key={pct}
                      type="button"
                      data-ui-scale-preset={pct}
                      onClick={() => update({ uiScale: pct / 100 })}
                      className={`h-8 rounded-[10px] text-[12px] font-semibold border transition ${
                        on
                          ? 'bg-white text-[#0a0a0c] border-white shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
                          : 'bg-white/[0.06] text-white/70 border-white/10 hover:bg-white/[0.12] hover:text-white'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Home layout */}
        <div className="mt-6">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">主页</div>
          <button
            type="button"
            onClick={() => setView('homeLayout')}
            className="w-full rounded-[20px] bg-white/[0.05] border border-white/10 p-3.5 flex items-center gap-3 text-left hover:bg-white/[0.08] transition"
            title="调整主页模块的显示与顺序"
          >
            <span className="w-9 h-9 rounded-[11px] bg-white/8 border border-white/10 flex items-center justify-center shrink-0">
              <LayoutGrid className="w-[17px] h-[17px] text-white/75" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold">主页布局</span>
            </span>
            <span className="text-[11.5px] font-semibold text-white/40 flex items-center gap-0.5 shrink-0 tabular-nums">
              {visibleModuleCount}/{layout.length}
              <ChevronRight className="w-4 h-4" />
            </span>
          </button>
        </div>

        {/* Desktop lyrics */}
        <div className="mt-6">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">桌面歌词</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">歌词行数</div>
                <div className="text-[12px] text-white/45 mt-0.5">
                  {dlConfig.mode === 'single' ? '单行：只显示当前歌词，更简洁' : '双行：当前歌词 + 翻译 / 下一句'}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 shrink-0">
                {[
                  { value: 'single' as const, label: '单行', icon: Rows2 },
                  { value: 'double' as const, label: '双行', icon: Rows3 },
                ].map(({ value, label, icon: Icon }) => {
                  const on = dlConfig.mode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      data-dl-setting-mode={value}
                      onClick={() => updateDl({ mode: value })}
                      className={`h-9 px-3 rounded-[12px] text-[12.5px] font-semibold border flex items-center justify-center gap-1.5 transition ${
                        on
                          ? 'bg-white text-[#0a0a0c] border-white shadow-[0_4px_12px_rgba(0,0,0,0.25)]'
                          : 'bg-white/[0.06] text-white/70 border-white/10 hover:bg-white/[0.12] hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="h-px bg-white/8" />
            {[
              {
                key: 'locked' as const,
                icon: Lock,
                title: '锁定位置',
                desc: '锁定后桌面歌词固定在当前位置，不能拖动；悬停歌词右上角可解锁，也可在这里解锁',
                value: dlConfig.locked,
                attr: 'lock',
              },
              {
                key: 'mouseThrough' as const,
                icon: MousePointerBan,
                title: '鼠标穿透',
                desc: '开启后鼠标点击会穿过桌面歌词窗口，不影响下方操作；可在这里或托盘菜单关闭',
                value: dlConfig.mouseThrough,
                attr: 'through',
              },
            ].map((row, idx) => {
              const Icon = row.icon;
              return (
                <React.Fragment key={row.key}>
                  {idx > 0 && <div className="h-px bg-white/8" />}
                  <button
                    type="button"
                    data-dl-setting={row.key}
                    onClick={() => updateDl({ [row.key]: !row.value } as Partial<DesktopLyricsConfig>)}
                    className="w-full rounded-[16px] px-1 py-1 flex items-center gap-3 text-left hover:bg-white/[0.06] transition"
                  >
                    <span className="w-8 h-8 rounded-[10px] bg-white/8 border border-white/10 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-white/70" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold">{row.title}</span>
                      <span className="block text-[11.5px] text-white/42 mt-0.5 leading-relaxed">{row.desc}</span>
                    </span>
                    <span
                      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                        row.value ? 'bg-[#fa2d48]' : 'bg-white/18'
                      }`}
                    >
                      <span
                        className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${
                          row.value ? 'left-6' : 'left-1'
                        }`}
                      />
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
            <div className="text-[11px] text-white/32 leading-relaxed">
              桌面歌词会记住在任意显示器上的最后位置，下次打开在原位显示。
            </div>
          </div>
        </div>

        {/* Desktop integration */}
        <div className="mt-6">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">桌面集成</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-1.5 flex flex-col">
            {[
              {
                key: 'minimizeToTray' as const,
                icon: LogOut,
                title: '关闭主窗口时最小化到系统托盘',
                desc: '关闭后继续在后台播放；右键托盘图标或托盘菜单可退出 Motify',
                value: settings.minimizeToTray !== false,
              },
              {
                key: 'globalMediaKeys' as const,
                icon: Keyboard,
                title: '全局媒体键',
                desc: '键盘上的播放/暂停、上一首、下一首直接控制 Motify（需系统支持媒体键）',
                value: settings.globalMediaKeys !== false,
              },
              {
                key: 'alwaysOnTop' as const,
                icon: Pin,
                title: '主窗口置顶',
                desc: '让 Motify 始终显示在其他窗口上方',
                value: Boolean(settings.alwaysOnTop),
              },
              {
                key: 'rememberWindowBounds' as const,
                icon: AppWindow,
                title: '记住窗口位置和大小',
                desc: '退出应用时保存主窗口的位置与大小，下次打开恢复到上次退出时的窗口状态',
                value: settings.rememberWindowBounds !== false,
              },
              {
                key: 'cloudListenSync' as const,
                icon: Sparkles,
                title: '同步听歌数据到酷狗云端',
                desc: '播放酷狗在线歌曲时，把听歌统计（云端听歌历史）与听歌时长（播放上报 / 等级时长）同步到已登录的酷狗账号',
                value: settings.cloudListenSync !== false,
              },
              {
                key: 'replayGain' as const,
                icon: Volume2,
                title: '响度均衡（ReplayGain）',
                desc: '读取本地音乐文件里的 R128 / ReplayGain 响度标签并自动补偿音量，不同歌曲之间不再忽大忽小',
                value: Boolean(settings.replayGain),
              },
              {
                key: 'localAutoWatch' as const,
                icon: FolderSync,
                title: '本地音乐文件夹自动监听',
                desc: '本地音乐文件夹里新增、删除或修改音频文件时，自动刷新本地曲库',
                value: settings.localAutoWatch !== false,
              },
            ].map((row, idx) => {
              const Icon = row.icon;
              return (
                <React.Fragment key={row.key}>
                  {idx > 0 && <div className="h-px bg-white/8 mx-3" />}
                  <button
                    data-setting={row.key}
                    onClick={() => update({ [row.key]: !row.value } as Partial<AppSettings>)}
                    className="w-full rounded-[16px] px-3 py-3 flex items-center gap-3 text-left hover:bg-white/[0.06] transition"
                  >
                    <span className="w-8 h-8 rounded-[10px] bg-white/8 border border-white/10 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-white/70" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold">{row.title}</span>
                      <span className="block text-[11.5px] text-white/42 mt-0.5 leading-relaxed">{row.desc}</span>
                    </span>
                    <span
                      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                        row.value ? 'bg-[#fa2d48]' : 'bg-white/18'
                      }`}
                    >
                      <span
                        className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${
                          row.value ? 'left-6' : 'left-1'
                        }`}
                      />
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Downloads & Logs */}
        <div className="mt-6">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">下载与诊断</div>
          <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold flex items-center gap-2">
                  <span>下载文件夹</span>
                  {settings.downloadDir ? (
                    <span className="chip h-5 px-2 text-[10px] !bg-white/10 text-white/60">自定义</span>
                  ) : null}
                </div>
                <div className="text-[11.5px] text-white/42 mt-0.5 break-all leading-relaxed" title={downloadDir}>
                  {downloadDir || '音乐/Motify'}
                </div>
                <div className="text-[11px] text-white/32 mt-1 leading-relaxed">
                  下载的歌曲会保存到这个文件夹；重名文件会自动追加序号。
                </div>
              </div>
              <div className="flex flex-col gap-1.5 shrink-0 w-[118px]">
                <button
                  onClick={chooseDownloadDir}
                  disabled={pickingDir}
                  className="chip h-8 text-[12px] w-full justify-center hover:!bg-white/20 disabled:opacity-55"
                  title="选择自定义下载文件夹"
                >
                  <FolderCog className="w-3.5 h-3.5" />
                  {pickingDir ? '选择中…' : '更改文件夹'}
                </button>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => {
                      window.electronAPI
                        ?.openDownloadFolder?.(settings.downloadDir || undefined)
                        .then(() => onToast?.('已打开下载文件夹'))
                        .catch(() => onToast?.('打开下载文件夹失败'));
                    }}
                    className="chip h-8 text-[12px] flex-1 justify-center hover:!bg-white/20"
                    title="打开下载文件夹"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    打开
                  </button>
                  {settings.downloadDir ? (
                    <button
                      onClick={() => {
                        update({ downloadDir: '' });
                        onToast?.('已恢复默认下载文件夹：音乐/Motify');
                      }}
                      className="chip h-8 w-8 px-0 justify-center hover:!bg-white/20 shrink-0"
                      title="恢复默认（音乐/Motify）"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
            <div className="h-px bg-white/8" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">运行日志</div>
                <div className="text-[11.5px] text-white/42 mt-0.5 truncate" title={logDir}>
                  {logDir || 'logs/motif-YYYY-MM-DD.log'}
                </div>
                <div className="text-[11px] text-white/32 mt-1 leading-relaxed">
                  封面加载失败、接口异常、播放错误等都会记录在这里，遇到问题可复制日志排查。
                </div>
              </div>
              <div className="flex flex-col gap-1.5 shrink-0">
                <span
                  onClick={() => {
                    openLogFolder()
                      .then((ok) => onToast?.(ok ? '已打开日志文件夹' : '打开日志文件夹失败'))
                      .catch(() => onToast?.('打开日志文件夹失败'));
                  }}
                  className="chip h-8 text-[12px] cursor-pointer hover:!bg-white/20 justify-center"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  打开
                </span>
                <span
                  onClick={() => {
                    copyRecentLogs(300)
                      .then((ok) => onToast?.(ok ? '已复制最近 300 行日志' : '暂无可复制的日志'))
                      .catch(() => onToast?.('复制日志失败'));
                  }}
                  className="chip h-8 text-[12px] cursor-pointer hover:!bg-white/20 justify-center"
                >
                  <ScrollText className="w-3.5 h-3.5" />
                  复制
                </span>
              </div>
            </div>
            <div className="h-px bg-white/8" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold">数据备份</div>
                <div className="text-[11px] text-white/32 mt-1 leading-relaxed">
                  把歌单、收藏、听歌统计与全部设置导出为一个 JSON 文件，换机或重装后可一键恢复（不包含登录凭据）。
                </div>
              </div>
              <div className="flex flex-col gap-1.5 shrink-0 w-[118px]">
                <button
                  type="button"
                  data-backup="export"
                  onClick={handleExportBackup}
                  className="chip h-8 text-[12px] w-full justify-center hover:!bg-white/20"
                  title="导出备份文件"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  导出备份
                </button>
                <button
                  type="button"
                  data-backup="import"
                  onClick={() => backupInputRef.current?.click()}
                  className="chip h-8 text-[12px] w-full justify-center hover:!bg-white/20"
                  title="从备份文件恢复"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  导入恢复
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files && e.target.files[0];
                    handleImportBackupFile(file);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>
            <div className="h-px bg-white/8" />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-semibold flex items-center gap-2">
                  <span>接口诊断</span>
                  {apiStats ? (
                    <span className="chip h-5 px-2 text-[10px] !bg-white/10 text-white/60">
                      缓存 {apiStats.cacheEntries} 条{apiStats.inflight > 0 ? ` · 进行中 ${apiStats.inflight}` : ''}
                    </span>
                  ) : null}
                </div>
                <div className="text-[11px] text-white/32 mt-1 leading-relaxed">
                  按接口统计请求次数、失败次数、缓存命中率与平均耗时；本地缓存可随时清空，不会影响登录与歌单。
                </div>
                {apiStats && apiStats.routes.length ? (
                  <div className="mt-2 rounded-xl bg-black/20 border border-white/8 overflow-hidden">
                    <div className="grid grid-cols-[1fr_44px_44px_52px_56px] gap-1 px-2.5 py-1.5 text-[10px] text-white/35 border-b border-white/8">
                      <span>接口</span>
                      <span className="text-right">请求</span>
                      <span className="text-right">失败</span>
                      <span className="text-right">缓存</span>
                      <span className="text-right">平均</span>
                    </div>
                    <div className="max-h-[168px] overflow-y-auto">
                      {apiStats.routes
                        .slice()
                        .sort((a, b) => b.calls - a.calls)
                        .map((r) => (
                          <div
                            key={r.route}
                            className="grid grid-cols-[1fr_44px_44px_52px_56px] gap-1 px-2.5 py-1 text-[10.5px] text-white/60"
                            title={r.lastError ? `最近错误：${r.lastError}` : undefined}
                          >
                            <span className="truncate text-white/70">{r.route}</span>
                            <span className="text-right tabular-nums">{r.calls}</span>
                            <span className={`text-right tabular-nums ${r.failures > 0 ? 'text-rose-300' : ''}`}>
                              {r.failures}
                            </span>
                            <span className="text-right tabular-nums">{r.cacheHits + r.staleHits}</span>
                            <span className="text-right tabular-nums">{r.avgMs}ms</span>
                          </div>
                        ))}
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 text-[11px] text-white/28">
                    {apiStats ? '本次运行还没有接口调用记录' : '统计数据仅在桌面端可用'}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1.5 shrink-0 w-[118px]">
                <button
                  type="button"
                  onClick={loadApiStats}
                  disabled={statsLoading}
                  className="chip h-8 text-[12px] w-full justify-center hover:!bg-white/20 disabled:opacity-55"
                  title="刷新接口统计"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${statsLoading ? 'animate-spin' : ''}`} />
                  刷新统计
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (cacheClearing) return;
                    setCacheClearing(true);
                    window.electronAPI
                      ?.kgClearCache?.()
                      .then((ok) => {
                        onToast?.(ok ? '已清空接口缓存' : '清空接口缓存失败');
                        loadApiStats();
                      })
                      .catch(() => onToast?.('清空接口缓存失败'))
                      .finally(() => setCacheClearing(false));
                  }}
                  disabled={cacheClearing}
                  className="chip h-8 text-[12px] w-full justify-center hover:!bg-white/20 disabled:opacity-55"
                  title="清空接口缓存"
                >
                  <DatabaseBackup className="w-3.5 h-3.5" />
                  清空缓存
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Account */}
        <div className="mt-6">
          <div className="text-[12px] font-bold uppercase tracking-[0.14em] text-white/40 mb-3">账号</div>
          {user ? (
            <div className="rounded-[20px] bg-white/[0.05] border border-white/10 p-3.5 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center overflow-hidden shrink-0">
                {user.avatar ? (
                  <img src={user.avatar} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <Heart className="w-4 h-4 text-white/70" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[14px] font-bold truncate">{user.nickname}</div>
                <div className="text-[12px] text-white/45">UID {user.userid}</div>
              </div>
              <button onClick={onLogout} className="chip h-8 text-[12px] hover:!bg-rose-500/25">
                <LogOut className="w-3.5 h-3.5" />
                退出登录
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenLogin}
              className="w-full rounded-[20px] bg-white/[0.05] border border-white/10 p-4 flex items-center justify-between hover:bg-white/[0.08] transition"
            >
              <div className="text-left">
                <div className="text-[13.5px] font-semibold">尚未登录酷狗概念版账号</div>
                <div className="text-[12px] text-white/45 mt-0.5">登录后才能搜索播放与同步歌单</div>
              </div>
              <span className="chip h-8 text-[12px]">
                <QrCode className="w-3.5 h-3.5" />
                去登录
              </span>
            </button>
          )}
        </div>

        <div className="mt-7 pt-4 border-t border-white/10 flex items-center gap-2 text-[11.5px] text-white/38">
          <img src={icoApp} alt="" draggable={false} className="w-3.5 h-3.5 rounded-[4px] object-cover shrink-0 select-none" />
          <span>Motify {__APP_VERSION__} · 酷狗概念版第三方桌面客户端 · 数据来自酷狗官方接口</span>
        </div>
          </>
        )}
        </div>
      </div>
    </div>
  );
};
