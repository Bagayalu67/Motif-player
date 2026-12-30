import React from 'react';
import { ChevronLeft, RotateCcw, Type } from 'lucide-react';
import { HANZI_SCRIPT_OPTIONS, HanziScript } from '../../utils/hanzi';

export interface LyricStylePatch {
  lyricFontScale?: number;
  lyricSpacing?: number;
  lyricWeight?: number;
  lyricScript?: HanziScript;
  lyricOffset?: number;
}

export interface LyricsStylePanelProps {
  lyricFontScale: number;
  lyricSpacing: number;
  lyricWeight: number;
  lyricScript: HanziScript;
  lyricOffset: number;
  onUpdate: (patch: LyricStylePatch) => void;
  onBack: () => void;
  onClose: () => void;
}

const LYRIC_WEIGHT_OPTIONS: Array<{ value: number; label: string; hint: string }> = [
  { value: 400, label: '常规', hint: '苹方 Regular：笔画较细、轻盈' },
  { value: 500, label: '中黑', hint: '苹方 Medium：粗细适中' },
  { value: 700, label: '加粗', hint: '苹方 Semibold：默认，与参考视频一致' },
];

const BTN_ON = 'bg-white text-[#0a0a0c] border-white shadow-[0_6px_16px_rgba(0,0,0,0.3)]';
const BTN_OFF =
  'bg-white/[0.06] text-white/70 border-white/10 hover:bg-white/[0.12] hover:text-white';

/** 歌词调节二级面板（原独立「歌词设置」弹层，已并入调节按钮） */
export const LyricsStylePanel: React.FC<LyricsStylePanelProps> = ({
  lyricFontScale,
  lyricSpacing,
  lyricWeight,
  lyricScript,
  lyricOffset,
  onUpdate,
  onBack,
  onClose,
}) => {
  const scalePct = Math.round(Math.min(135, Math.max(75, lyricFontScale * 100)));
  const spacingPct = Math.round(Math.min(170, Math.max(70, (lyricSpacing || 1) * 100)));
  const weightLabel = lyricWeight >= 650 ? '加粗' : lyricWeight >= 450 ? '中黑' : '常规';
  const scriptHint = HANZI_SCRIPT_OPTIONS.find((o) => o.value === lyricScript)?.hint || '';
  const offsetClamped = Math.min(2, Math.max(-2, lyricOffset));
  const offsetLabel = `${offsetClamped > 0 ? '+' : ''}${offsetClamped.toFixed(1)}s`;

  return (
    <div className="ly-menu w-[340px] rounded-[20px] p-3.5 anim-pop max-h-[84vh] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button onClick={onBack} className="icon-btn w-7 h-7 -ml-1" title="返回调节">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <Type className="w-4 h-4 text-white/70" />
          <span className="text-[13px] font-bold tracking-[-0.01em]">歌词调节</span>
        </div>
        <button
          onClick={() =>
            onUpdate({
              lyricFontScale: 1,
              lyricSpacing: 1,
              lyricWeight: 700,
              lyricScript: 'sc',
              lyricOffset: 0,
            })
          }
          className="icon-btn w-7 h-7"
          title="恢复默认（字号 / 行距 / 字重 / 简体 / 同步）"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body (scrollable) */}
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain -mr-1.5 pr-1.5 pb-0.5">
        <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-white/70">
          <span>歌词字号</span>
          <span className="tabular-nums text-white/85">{scalePct}%</span>
        </div>
        <div className="relative h-6 flex items-center mb-2.5">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-white"
              style={{ width: `${Math.round(((scalePct - 75) / (135 - 75)) * 100)}%` }}
            />
          </div>
          <input
            type="range"
            min={75}
            max={135}
            step={5}
            value={scalePct}
            onChange={(e) => onUpdate({ lyricFontScale: Number(e.target.value) / 100 })}
            onWheel={(e) => {
              const delta = e.deltaY < 0 ? 5 : -5;
              const next = Math.min(135, Math.max(75, scalePct + delta));
              onUpdate({ lyricFontScale: next / 100 });
            }}
            className="ly-range relative z-10"
            aria-label="歌词字号"
          />
        </div>

        <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-white/70">
          <span>歌词行距</span>
          <span className="tabular-nums text-white/85">{spacingPct}%</span>
        </div>
        <div className="relative h-6 flex items-center mb-2.5">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full rounded-full bg-white"
              style={{ width: `${Math.round(((spacingPct - 70) / (170 - 70)) * 100)}%` }}
            />
          </div>
          <input
            type="range"
            min={70}
            max={170}
            step={5}
            value={spacingPct}
            onChange={(e) => onUpdate({ lyricSpacing: Number(e.target.value) / 100 })}
            onWheel={(e) => {
              const delta = e.deltaY < 0 ? 5 : -5;
              const next = Math.min(170, Math.max(70, spacingPct + delta));
              onUpdate({ lyricSpacing: next / 100 });
            }}
            className="ly-range relative z-10"
            aria-label="歌词行距"
          />
        </div>

        <div className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-white/70">
          <span>歌词字重</span>
          <span className="text-white/85">{weightLabel}</span>
        </div>
        <div className="mb-2.5 grid grid-cols-3 gap-1.5">
          {LYRIC_WEIGHT_OPTIONS.map((opt) => {
            const on = Math.abs(lyricWeight - opt.value) < 50;
            return (
              <button
                key={opt.value}
                onClick={() => onUpdate({ lyricWeight: opt.value })}
                className={`h-8 rounded-[10px] text-[12.5px] border transition ${on ? BTN_ON : BTN_OFF}`}
                style={{ fontWeight: opt.value }}
                title={opt.hint}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-white/70">
          <span>字体地区</span>
          <span className="text-[10.5px] font-medium text-white/45">原字即繁时保持原文</span>
        </div>
        <div className="mb-1.5 grid grid-cols-2 gap-1.5">
          {HANZI_SCRIPT_OPTIONS.map((opt) => {
            const on = lyricScript === opt.value;
            return (
              <button
                key={opt.value}
                onClick={() => onUpdate({ lyricScript: opt.value })}
                className={`h-8 rounded-[10px] text-[12px] font-semibold border transition ${on ? BTN_ON : BTN_OFF}`}
                title={opt.hint}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        <div className="mb-2.5 text-[10.5px] font-medium leading-relaxed text-white/38">{scriptHint}</div>

        <div className="mb-1 flex items-center justify-between text-[12px] font-semibold text-white/70">
          <span>时间偏移</span>
          <span className="tabular-nums text-white/85">{offsetLabel}</span>
        </div>
        <div className="relative h-6 flex items-center">
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20">
            <div
              className="absolute top-0 h-full rounded-full bg-white"
              style={{
                left: `${offsetClamped >= 0 ? 50 : 50 - Math.abs(offsetClamped) * 25}%`,
                width: `${Math.abs(offsetClamped) * 25}%`,
              }}
            />
          </div>
          <input
            type="range"
            min={-20}
            max={20}
            step={1}
            value={Math.round(offsetClamped * 10)}
            onChange={(e) => onUpdate({ lyricOffset: Number(e.target.value) / 10 })}
            onWheel={(e) => {
              const delta = e.deltaY < 0 ? 1 : -1;
              const next = Math.min(20, Math.max(-20, Math.round(offsetClamped * 10) + delta));
              onUpdate({ lyricOffset: next / 10 });
            }}
            className="ly-range relative z-10"
            aria-label="歌词时间偏移"
          />
        </div>
        <div className="mt-1 flex items-center justify-between text-[10.5px] font-medium text-white/40">
          <span>-2.0s</span>
          <span className="text-white/55">同步</span>
          <span>+2.0s</span>
        </div>
        <div className="mt-1.5 text-[10.5px] font-medium leading-relaxed text-white/32">
          所有调整立即生效并同步到桌面歌词 / 任务栏歌词与设置页；滑块上滚动鼠标滚轮可微调，正值让歌词更早出现。
        </div>
      </div>

      {/* Footer */}
      <div className="mt-2 flex items-center gap-2 shrink-0">
        <button
          onClick={onBack}
          className="flex-1 h-8 rounded-[11px] bg-white/[0.06] border border-white/10 hover:bg-white/[0.12] flex items-center justify-center gap-1 text-[12.5px] font-semibold text-white/85 transition"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          返回调节
        </button>
        <button onClick={onClose} className="btn-accent h-8 px-5 rounded-[11px] text-[12.5px] font-bold">
          完成
        </button>
      </div>
    </div>
  );
};
