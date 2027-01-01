import React, { useEffect, useRef } from 'react';
import {
  AudioLines,
  Blend,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mic,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import {
  DEFAULT_TONE,
  EQ_PRESETS,
  EqualizerState,
  REVERB_TYPE_OPTIONS,
  ToneSettings,
  VIPER_STYLE_OPTIONS,
} from '../../services/storage';
import { VocalAiState } from '../../hooks/usePlayer';
import { HanziScript } from '../../utils/hanzi';
import { LyricsStylePanel, LyricStylePatch } from './LyricsStylePanel';

/** 调节按钮的三级视图：一级菜单 root（音量可直接滑动 + 歌词 / 调音 / 淡入淡出入口）→ 二级 歌词 / 调音 / 淡入淡出 → 调音内的专业调音三级 */
export type AdjustView = 'root' | 'lyrics' | 'tone' | 'pro' | 'fade';

export interface CrossfadePatch {
  enabled?: boolean;
  duration?: number;
}

interface TonePanelProps {
  tone: ToneSettings;
  equalizer: EqualizerState;
  volume: number;
  muted: boolean;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  view: AdjustView;
  onViewChange: (view: AdjustView) => void;
  onChange: (patch: Partial<ToneSettings>) => void;
  onSetEqualizer: (next: EqualizerState) => void;
  onOpenEqualizer: () => void;
  /* 歌词调节（原独立「歌词设置」弹层） */
  lyricFontScale: number;
  lyricSpacing: number;
  lyricWeight: number;
  lyricScript: HanziScript;
  lyricOffset: number;
  onUpdateLyricSettings: (patch: LyricStylePatch) => void;
  /* 人声 / 伴奏（原独立按钮，已并入调音） */
  vocalBalance: number;
  vocalAi?: VocalAiState;
  onSetVocalBalance: (value: number) => void;
  onPrepareVocal?: () => void;
  /* 淡入 / 淡出（crossfade） */
  crossfadeEnabled: boolean;
  crossfadeDuration: number;
  onChangeCrossfade: (patch: CrossfadePatch) => void;
  onClose: () => void;
}

const fmtDb = (v: number) => `${v > 0 ? '+' : ''}${v} dB`;

/** 单项复原按钮：只把对应的一个选项恢复默认值，不影响其它调音项 */
const ResetBtn: React.FC<{
  onClick: () => void;
  isDefault?: boolean;
  title?: string;
}> = ({ onClick, isDefault = false, title = '复原该项' }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={isDefault}
    title={isDefault ? '已是默认值' : title}
    className={`icon-btn w-[22px] h-[22px] shrink-0 transition-opacity ${
      isDefault ? 'opacity-25' : 'opacity-65 hover:opacity-100'
    }`}
  >
    <RotateCcw className="w-[12px] h-[12px]" />
  </button>
);

/** 分组标题右侧的复原按钮：一次只复原本组 */
const GroupReset: React.FC<{ onClick: () => void; active: boolean; title?: string }> = ({
  onClick,
  active,
  title = '复原本组',
}) => (
  <ResetBtn onClick={onClick} isDefault={!active} title={title} />
);

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  onChange: (v: number) => void;
  onReset?: () => void;
  /** 该项的默认值，用于判断复原按钮是否需要置灰 */
  defaultValue?: number;
  hint?: string;
  center?: boolean;
  disabled?: boolean;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  display,
  onChange,
  onReset,
  defaultValue,
  hint,
  disabled,
}) => {
  const pct = Math.round(((value - min) / (max - min)) * 100);
  return (
    <div className={disabled ? 'opacity-45' : ''}>
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-semibold text-white/74" title={hint || label}>
          {label}
        </span>
        <span className="flex items-center gap-0.5 shrink-0">
          <span
            className="text-[11.5px] font-semibold tabular-nums text-white/88 cursor-default"
            title={onReset ? '双击也可复位' : undefined}
            onDoubleClick={onReset}
          >
            {display}
          </span>
          {onReset && (
            <ResetBtn
              onClick={onReset}
              isDefault={defaultValue !== undefined && Math.abs(value - defaultValue) < 0.001}
              title={`复原「${label}」`}
            />
          )}
        </span>
      </div>
      <div className="relative h-6 flex items-center">
        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
          <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="ly-range relative z-10"
          aria-label={label}
        />
      </div>
      {hint && <div className="mt-0.5 text-[10.5px] font-medium leading-snug text-white/32">{hint}</div>}
    </div>
  );
};

const Toggle: React.FC<{ on: boolean; onClick: () => void; title: string; small?: boolean }> = ({
  on,
  onClick,
  title,
  small,
}) => (
  <button
    onClick={onClick}
    title={title}
    className={`relative shrink-0 rounded-full transition-colors duration-200 ${small ? 'w-[42px] h-[24px]' : 'w-[48px] h-[28px]'} ${
      on ? 'bg-[#30d158]' : 'bg-white/18'
    }`}
  >
    <span
      className={`absolute top-[3px] rounded-full bg-white shadow-md transition-all duration-200 ${
        small ? 'w-[18px] h-[18px]' : 'w-[22px] h-[22px]'
      } ${on ? (small ? 'left-[21px]' : 'left-[23px]') : 'left-[3px]'}`}
    />
  </button>
);

const CHIP = 'h-8 rounded-[10px] text-[11.5px] font-semibold border transition-all';
const CHIP_ON = 'bg-white text-[#0a0a0c] border-white shadow-[0_6px_16px_rgba(0,0,0,0.3)]';
const CHIP_OFF = 'bg-white/[0.06] text-white/72 border-white/10 hover:bg-white/[0.12] hover:text-white';

const CARD = 'rounded-[16px] bg-white/[0.045] border border-white/[0.07] px-3.5 py-2';
const CARD_TITLE = 'flex items-center gap-1.5 text-[12px] font-bold tracking-[0.02em] text-white/82 leading-[18px]';

const VocalCard: React.FC<{
  vocalBalance: number;
  vocalAi?: VocalAiState;
  onSetVocalBalance: (value: number) => void;
  onPrepareVocal?: () => void;
}> = ({ vocalBalance, vocalAi, onSetVocalBalance, onPrepareVocal }) => {
  const pct = Math.round(Math.min(1, Math.max(0, vocalBalance)) * 100);
  const isDefault = Math.abs(vocalBalance - 0.5) < 0.01;
  const status = vocalAi?.status || 'idle';
  const aiPct = Math.round(Math.min(1, Math.max(0, vocalAi?.progress || 0)) * 100);
  const stageLabel =
    vocalAi?.stage === 'fetch'
      ? '正在读取音频…'
      : vocalAi?.stage === 'decode'
        ? '正在解码音频…'
        : vocalAi?.stage === 'cache'
          ? '正在检查分离缓存…'
          : vocalAi?.stage === 'model'
            ? '正在下载 AI 分离模型'
            : vocalAi?.stage === 'separate'
              ? `AI 人声分离中 ${aiPct}%`
              : '正在准备 AI 分轨…';
  const set = (v: number) => onSetVocalBalance(Math.min(1, Math.max(0, v)));
  return (
    <div className={CARD}>
      <div className="flex items-center justify-between">
        <div className={CARD_TITLE}>
          <Mic className="w-3.5 h-3.5 text-white/65" />
          人声 / 伴奏
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[11.5px] font-semibold tabular-nums text-white/88">
            {isDefault ? '原声' : `${pct}%`}
          </span>
          <ResetBtn onClick={() => onSetVocalBalance(0.5)} isDefault={isDefault} title="复原人声 / 伴奏（原声）" />
        </div>
      </div>
      <div className="relative h-6 flex items-center">
        <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
          <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={pct}
          onChange={(e) => set(Number(e.target.value) / 100)}
          className="ly-range relative z-10"
          aria-label="人声 / 伴奏平衡"
        />
      </div>
      <div className="flex items-center justify-between text-[10.5px] font-medium text-white/40">
        <span className={pct === 0 ? '!text-white/85 !font-semibold' : ''}>纯伴奏</span>
        <span className="text-white/55">原声（50）</span>
        <span className={pct === 100 ? '!text-white/85 !font-semibold' : ''}>纯人声</span>
      </div>

      {/* AI 分轨状态：MDX-Net 模型在本地 CPU 运行，首次使用会下载约 64 MB 模型 */}
      <div className="mt-2 rounded-[14px] px-3 py-2 lg-inset">
        {status === 'ready' ? (
          <div className="flex items-start gap-2">
            <span className="mt-[1px] w-4 h-4 rounded-full ok-soft flex items-center justify-center shrink-0">
              <Sparkles className="w-2.5 h-2.5 ok-fg" />
            </span>
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-white/90 leading-tight">AI 分轨已启用</div>
              <div className="text-[10.5px] font-medium text-white/48 leading-snug mt-0.5">
                拉到最右只剩 AI 提取的人声，拉到最左只剩伴奏，中间为真实混音。
              </div>
            </div>
          </div>
        ) : status === 'preparing' ? (
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/90 min-w-0">
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-white/70" />
                <span className="truncate">{stageLabel}</span>
              </span>
              <span className="text-[11px] font-semibold tabular-nums text-white/55 shrink-0">{aiPct}%</span>
            </div>
            <div className="mt-1.5 h-[5px] rounded-full bg-white/14 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#ffe0b5] via-white to-[#a5f3ec] transition-[width] duration-300"
                style={{ width: `${Math.max(4, aiPct)}%` }}
              />
            </div>
            <div className="mt-1 text-[10.5px] font-medium text-white/42 leading-snug">
              模型在启动时预加载并常驻内存，Windows 下自动启用显卡加速；正在处理当前歌曲，完成前先用中置声道近似，完成后自动无缝切换为 AI 分轨。
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[#fecdd3] leading-tight">AI 分轨不可用</div>
              <div className="text-[10.5px] font-medium text-white/48 leading-snug mt-0.5 break-words">
                {vocalAi?.message || '分离失败'}；当前使用中置声道近似。
              </div>
            </div>
            <button
              onClick={() => onPrepareVocal?.()}
              className="shrink-0 h-6 px-2.5 rounded-full text-[11px] font-semibold bg-white/12 border border-white/16 text-white/90 hover:bg-white/20 transition"
            >
              重试
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-medium text-white/50 leading-snug">
              开启 AI 分轨后可获得真正的纯人声 / 纯伴奏
            </span>
            <button
              onClick={() => onPrepareVocal?.()}
              className="shrink-0 h-6 px-2.5 rounded-full text-[11px] font-semibold bg-white/12 border border-white/16 text-white/90 hover:bg-white/20 transition"
            >
              启用
            </button>
          </div>
        )}
      </div>
      <div className="mt-1.5 text-[10.5px] font-medium leading-snug text-white/32">
        向左拉：人声减小直到只剩伴奏；向右拉：人声突出、伴奏减小直到只剩人声。
      </div>
    </div>
  );
};

export const TonePanel: React.FC<TonePanelProps> = ({
  tone,
  equalizer,
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
  view,
  onViewChange,
  onChange,
  onSetEqualizer,
  onOpenEqualizer,
  lyricFontScale,
  lyricSpacing,
  lyricWeight,
  lyricScript,
  lyricOffset,
  onUpdateLyricSettings,
  vocalBalance,
  vocalAi,
  onSetVocalBalance,
  onPrepareVocal,
  crossfadeEnabled,
  crossfadeDuration,
  onChangeCrossfade,
  onClose,
}) => {
  const eqPreset = EQ_PRESETS.find((p) => p.id === equalizer.preset);
  const eqFlat = equalizer.gains.every((g) => Math.abs(g) < 0.01);
  const eqSubtitle = equalizer.enabled
    ? `已启用 · ${eqPreset?.label || '自定义'}`
    : eqFlat
      ? '原声直通'
      : '自定义曲线未启用';

  const toggleEq = () => {
    if (!equalizer.enabled) {
      if (eqFlat) {
        const pop = EQ_PRESETS.find((p) => p.id === 'pop')!;
        onSetEqualizer({ enabled: true, preset: pop.id, gains: [...pop.gains] });
        return;
      }
      onSetEqualizer({ ...equalizer, enabled: true });
    } else {
      onSetEqualizer({ ...equalizer, enabled: false });
    }
  };

  const viperPreset = VIPER_STYLE_OPTIONS.find((o) => o.id === tone.viperStyle) || VIPER_STYLE_OPTIONS[0];
  const viperRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tone.viperEnabled) return;
    const id = window.setTimeout(() => {
      viperRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(id);
  }, [tone.viperEnabled]);
  const volPct = Math.round((muted ? 0 : volume) * 100);

  const anyActive =
    Math.abs(tone.balance) > 0.005 ||
    Math.round(tone.width) !== 50 ||
    tone.spatial > 0 ||
    tone.reverbMix > 0 ||
    tone.bassBoost > 0 ||
    Math.abs(tone.clarity) > 0 ||
    tone.air > 0 ||
    tone.compressor > 0 ||
    tone.loudness > 0 ||
    tone.viperEnabled ||
    equalizer.enabled;

  const proActive =
    tone.bassBoost > 0 || tone.clarity !== 0 || tone.air > 0 || tone.compressor > 0 || tone.loudness > 0;

  const resetBalance = () => onChange({ balance: DEFAULT_TONE.balance });
  const resetEq = () => onSetEqualizer({ enabled: false, preset: 'flat', gains: [0, 0, 0, 0, 0] });
  const resetSpatial = () => onChange({ width: DEFAULT_TONE.width, spatial: DEFAULT_TONE.spatial });
  const resetReverb = () =>
    onChange({
      reverbType: DEFAULT_TONE.reverbType,
      reverbMix: DEFAULT_TONE.reverbMix,
      reverbSize: DEFAULT_TONE.reverbSize,
    });
  const resetViper = () =>
    onChange({
      viperEnabled: DEFAULT_TONE.viperEnabled,
      viperStyle: DEFAULT_TONE.viperStyle,
      viperAmount: DEFAULT_TONE.viperAmount,
    });

  const balanceActive = Math.abs(tone.balance) > 0.005;
  const spatialActive = Math.round(tone.width) !== 50 || tone.spatial > 0;
  const eqActive = equalizer.enabled || !eqFlat;
  const reverbActive =
    tone.reverbMix > 0 || tone.reverbType !== DEFAULT_TONE.reverbType || tone.reverbSize !== DEFAULT_TONE.reverbSize;
  const viperActive =
    tone.viperEnabled || tone.viperStyle !== DEFAULT_TONE.viperStyle || tone.viperAmount !== DEFAULT_TONE.viperAmount;

  const lyricScalePct = Math.round(Math.min(135, Math.max(75, lyricFontScale * 100)));
  const lyricSpacingPct = Math.round(Math.min(170, Math.max(70, (lyricSpacing || 1) * 100)));
  const lyricWeightLabel = lyricWeight >= 650 ? '加粗' : lyricWeight >= 450 ? '中黑' : '常规';

  const ITEM =
    'w-full flex items-center gap-3 px-2.5 py-2 rounded-[12px] text-left transition hover:bg-white/[0.09] active:scale-[0.985]';

  if (view === 'root') {
    return (
      <div className="ly-menu w-[292px] rounded-[20px] p-2.5 anim-pop">
        {/* 音量：一级菜单内可直接拖动滑块；滚轮只在喇叭图标上微调，避免在音量条上误触 */}
        <div className="rounded-[14px] bg-white/[0.05] border border-white/[0.07] px-3 pt-2 pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[12px] font-bold tracking-[0.02em] text-white/82 leading-[18px]">
              {muted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-white/65" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-white/65" />
              )}
              音量
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[15px] font-bold tabular-nums leading-none text-white/95">
                {volPct}
                <span className="text-[10.5px] font-semibold text-white/45 ml-0.5">%</span>
              </span>
              <button
                className={`icon-btn w-7 h-7 ${muted ? 'is-on' : ''}`}
                onClick={onToggleMute}
                onWheel={(e) => {
                  const delta = e.deltaY < 0 ? 0.04 : -0.04;
                  const base = muted ? 0 : volume;
                  const next = Math.min(1, Math.max(0, Math.round((base + delta) * 100) / 100));
                  onVolumeChange(next);
                }}
                title={muted ? '取消静音（在图标上滚动滚轮可调音量）' : '静音（在图标上滚动滚轮可调音量）'}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-[15px] h-[15px]" />
                ) : (
                  <Volume2 className="w-[15px] h-[15px]" />
                )}
              </button>
            </div>
          </div>
          <div className="relative h-6 flex items-center mt-0.5">
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 h-[6px] rounded-full bg-white/20 overflow-hidden">
              <div className="h-full rounded-full bg-white" style={{ width: `${volPct}%` }} />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={volPct}
              onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
              className="ly-range relative z-10"
              aria-label="音量"
            />
          </div>
        </div>

        {/* 歌词调节 / 调音：点击进入二级面板 */}
        <div className="mt-1.5 space-y-0.5">
          <button className={ITEM} onClick={() => onViewChange('lyrics')} title="歌词字号 / 行距 / 字重 / 字体 / 时间偏移">
            <span className="w-8 h-8 rounded-[10px] bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
              <Type className="w-[16px] h-[16px] text-white/85" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] font-semibold leading-tight text-white/92">歌词调节</span>
              <span className="block text-[10.5px] font-medium text-white/40 mt-0.5 truncate">
                字号 {lyricScalePct}% · 行距 {lyricSpacingPct}% · {lyricWeightLabel}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-white/35 shrink-0" />
          </button>
          <button className={ITEM} onClick={() => onViewChange('tone')} title="音量平衡 / 均衡 / 空间效果 / 混响 / 蝰蛇音效">
            <span className="w-8 h-8 rounded-[10px] bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
              <AudioLines className="w-[16px] h-[16px] text-white/85" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-white/92">
                调音
                {anyActive && (
                  <span className="px-1.5 py-[1px] rounded-full ok-badge text-[9.5px] font-semibold">
                    生效中
                  </span>
                )}
              </span>
              <span className="block text-[10.5px] font-medium text-white/40 mt-0.5 truncate">
                {tone.viperEnabled ? '均衡 · 空间 · 混响 · 蝰蛇音效' : '音量平衡 · 均衡 · 空间 · 混响'}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-white/35 shrink-0" />
          </button>
          <button
            className={ITEM}
            onClick={() => onViewChange('fade')}
            title="淡入 / 淡出：切歌时当前歌曲淡出、下一首同时淡入"
          >
            <span className="w-8 h-8 rounded-[10px] bg-white/[0.08] border border-white/10 flex items-center justify-center shrink-0">
              <Blend className="w-[16px] h-[16px] text-white/85" />
            </span>
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight text-white/92">
                淡入 / 淡出
                {crossfadeEnabled && (
                  <span className="px-1.5 py-[1px] rounded-full ok-badge text-[9.5px] font-semibold tabular-nums">
                    {Math.round(Math.min(12, Math.max(1, Number(crossfadeDuration) || 6)))} 秒
                  </span>
                )}
              </span>
              <span className="block text-[10.5px] font-medium text-white/40 mt-0.5 truncate">
                {crossfadeEnabled ? '歌曲结束前自动重叠过渡' : '已关闭 · 直接切换'}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-white/35 shrink-0" />
          </button>
        </div>
      </div>
    );
  }

  if (view === 'lyrics') {
    return (
      <LyricsStylePanel
        lyricFontScale={lyricFontScale}
        lyricSpacing={lyricSpacing}
        lyricWeight={lyricWeight}
        lyricScript={lyricScript}
        lyricOffset={lyricOffset}
        onUpdate={onUpdateLyricSettings}
        onBack={() => onViewChange('root')}
        onClose={onClose}
      />
    );
  }

  if (view === 'pro') {
    return (
      <div className="ly-menu w-[340px] rounded-[20px] p-4 anim-pop max-h-[84vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onViewChange('tone')}
              className="icon-btn w-7 h-7 -ml-1"
              title="返回调音"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <AudioLines className="w-4 h-4 text-white/70" />
            <span className="text-[13px] font-bold tracking-[-0.01em]">专业调音</span>
          </div>
        </div>
        <div className="text-[10.5px] font-medium leading-relaxed text-white/38 mb-3 shrink-0">
          进阶音色与动态处理，可搭配不同耳机与听音环境微调；全部为实时处理，不影响下载文件。
        </div>

        <div className="space-y-2.5 flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain -mr-1.5 pr-1.5">
          <SliderRow
            label="低音增强"
            value={tone.bassBoost}
            min={0}
            max={12}
            step={1}
            display={tone.bassBoost > 0 ? fmtDb(tone.bassBoost) : '关闭'}
            onChange={(v) => onChange({ bassBoost: v })}
            onReset={() => onChange({ bassBoost: 0 })}
            defaultValue={0}
            hint="提升 105Hz 以下的低频量感，鼓点与贝斯更饱满"
          />
          <SliderRow
            label="人声清晰度"
            value={tone.clarity}
            min={-6}
            max={9}
            step={1}
            display={tone.clarity === 0 ? '原声' : fmtDb(tone.clarity)}
            onChange={(v) => onChange({ clarity: v })}
            onReset={() => onChange({ clarity: 0 })}
            defaultValue={0}
            center
            hint="中频 2.8kHz 附近：提高让人声更靠前，降低可柔化齿音"
          />
          <SliderRow
            label="高频空气感"
            value={tone.air}
            min={0}
            max={9}
            step={1}
            display={tone.air > 0 ? fmtDb(tone.air) : '关闭'}
            onChange={(v) => onChange({ air: v })}
            onReset={() => onChange({ air: 0 })}
            defaultValue={0}
            hint="提亮 9.5kHz 以上的泛音，弦乐与镲片更通透"
          />
          <SliderRow
            label="动态压缩"
            value={tone.compressor}
            min={0}
            max={100}
            step={5}
            display={tone.compressor > 0 ? `${tone.compressor}%` : '关闭'}
            onChange={(v) => onChange({ compressor: v })}
            onReset={() => onChange({ compressor: 0 })}
            defaultValue={0}
            hint="缩小大小音量的落差，小音量细节更清楚、吵杂环境更耐听"
          />
          <SliderRow
            label="响度补偿"
            value={tone.loudness}
            min={0}
            max={100}
            step={5}
            display={tone.loudness > 0 ? `+${Math.round(tone.loudness * 0.5) / 10} dB` : '关闭'}
            onChange={(v) => onChange({ loudness: v })}
            onReset={() => onChange({ loudness: 0 })}
            defaultValue={0}
            hint="整体提升输出音量，补偿压缩后的响度损失；请留意不要过载"
          />
        </div>

        <div className="mt-3 flex items-center gap-2 shrink-0">
          <button
            onClick={() => onViewChange('tone')}
            className="flex-1 h-8 rounded-[11px] bg-white/[0.06] border border-white/10 hover:bg-white/[0.12] flex items-center justify-center gap-1 text-[12.5px] font-semibold text-white/85"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            返回调音
          </button>
          <button onClick={onClose} className="btn-accent h-8 px-5 rounded-[11px] text-[12.5px] font-bold">
            完成
          </button>
        </div>
      </div>
    );
  }

  if (view === 'fade') {
    const dur = Math.round(Math.min(12, Math.max(1, Number(crossfadeDuration) || 6)));
    return (
      <div className="ly-menu w-[340px] rounded-[20px] p-3.5 anim-pop max-h-[84vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between mb-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button onClick={() => onViewChange('root')} className="icon-btn w-7 h-7 -ml-1" title="返回调节">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <Blend className="w-4 h-4 text-white/70" />
            <span className="text-[13px] font-bold tracking-[-0.01em]">淡入 / 淡出</span>
            {crossfadeEnabled && (
              <span className="px-1.5 py-[1px] rounded-full ok-badge text-[10px] font-semibold">
                已开启
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5 flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain -mr-1.5 pr-1.5 pb-0.5">
          {/* 总开关 */}
          <div className={CARD}>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className={CARD_TITLE}>启用淡入淡出</div>
                <div className="text-[10.5px] font-medium text-white/42 mt-1 leading-snug">
                  歌曲结束前自动开始过渡：当前歌曲淡出，下一首同时淡入，两首重叠不中断
                </div>
              </div>
              <Toggle
                small
                on={crossfadeEnabled}
                onClick={() => onChangeCrossfade({ enabled: !crossfadeEnabled })}
                title={crossfadeEnabled ? '关闭淡入淡出' : '开启淡入淡出'}
              />
            </div>
          </div>

          {/* 过渡时长 */}
          <div className={`${CARD} ${crossfadeEnabled ? '' : 'opacity-45'}`}>
            <SliderRow
              label="过渡时长"
              value={dur}
              min={1}
              max={12}
              step={1}
              display={`${dur} 秒`}
              onChange={(v) => {
                if (crossfadeEnabled) onChangeCrossfade({ duration: Math.round(v) });
              }}
              onReset={() => onChangeCrossfade({ duration: 6 })}
              defaultValue={6}
              disabled={!crossfadeEnabled}
              hint={`从歌曲结束前 ${dur} 秒开始淡出当前歌曲并淡入下一首；时间越长两首重叠越久、过渡越舒缓`}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="mt-2 flex items-center gap-2 shrink-0">
          <button
            onClick={() => onViewChange('root')}
            className="flex-1 h-8 rounded-[11px] bg-white/[0.06] border border-white/10 hover:bg-white/[0.12] flex items-center justify-center gap-1 text-[12.5px] font-semibold text-white/85"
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
  }

  return (
    <div className="ly-menu w-[340px] rounded-[20px] p-3.5 anim-pop max-h-[84vh] flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between mb-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button onClick={() => onViewChange('root')} className="icon-btn w-7 h-7 -ml-1" title="返回调节">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <AudioLines className="w-4 h-4 text-white/70" />
          <span className="text-[13px] font-bold tracking-[-0.01em]">调音</span>
          {anyActive && (
            <span className="px-1.5 py-[1px] rounded-full ok-badge text-[10px] font-semibold">
              生效中
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1.5 flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain -mr-1.5 pr-1.5 pb-0.5">
        {/* 人声 / 伴奏（原独立按钮已并入调音） */}
        <VocalCard
          vocalBalance={vocalBalance}
          vocalAi={vocalAi}
          onSetVocalBalance={onSetVocalBalance}
          onPrepareVocal={onPrepareVocal}
        />

        {/* 音量平衡 */}
        <div className={CARD}>
          <div className={'flex items-center justify-between mb-0.5'}>
            <div className={CARD_TITLE}>音量平衡</div>
            <GroupReset onClick={resetBalance} active={balanceActive} title="复原音量平衡" />
          </div>
          <SliderRow
            label="左右声道平衡"
            value={Math.round(tone.balance * 100)}
            min={-100}
            max={100}
            step={5}
            center
            display={
              Math.round(tone.balance * 100) === 0
                ? '居中'
                : tone.balance < 0
                  ? `左 ${Math.abs(Math.round(tone.balance * 100))}%`
                  : `右 ${Math.round(tone.balance * 100)}%`
            }
            onChange={(v) => onChange({ balance: v / 100 })}
            onReset={() => onChange({ balance: 0 })}
            defaultValue={0}
          />
        </div>

        {/* 均衡 */}
        <div className={CARD}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[12px] font-bold tracking-[0.02em] text-white/82 leading-[18px]">
              均衡
              <span className="text-[10.5px] font-medium text-white/38 truncate">{eqSubtitle}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <GroupReset onClick={resetEq} active={eqActive} title="复原均衡（关闭并回到原声）" />
              <Toggle small on={equalizer.enabled} onClick={toggleEq} title={equalizer.enabled ? '关闭均衡器' : '开启均衡器'} />
            </div>
          </div>
          <button
            onClick={onOpenEqualizer}
            className="mt-1.5 w-full h-8 rounded-[11px] bg-white/[0.06] border border-white/10 hover:bg-white/[0.12] flex items-center justify-between px-3 text-[11.5px] font-semibold text-white/80 transition"
          >
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-white/60" />
              5 段均衡 · 预设与精细调节
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-white/45" />
          </button>
        </div>

        {/* 空间效果 */}
        <div className={CARD}>
          <div className="flex items-center justify-between mb-0.5">
            <div className={CARD_TITLE}>
              <Waves className="w-3.5 h-3.5 text-white/55" />
              空间效果
            </div>
            <GroupReset onClick={resetSpatial} active={spatialActive} title="复原空间效果" />
          </div>
          <div className="space-y-1">
            <SliderRow
              label="声场宽度"
              value={tone.width}
              min={0}
              max={100}
              step={5}
              center
              display={
                tone.width === 50
                  ? '原声'
                  : tone.width > 50
                    ? `加宽 +${tone.width - 50}%`
                    : `收窄 ${50 - tone.width}%`
              }
              onChange={(v) => onChange({ width: v })}
              onReset={() => onChange({ width: 50 })}
            defaultValue={50}
            />
            <SliderRow
              label="环绕感"
              value={tone.spatial}
              min={0}
              max={100}
              step={5}
              display={tone.spatial > 0 ? `${tone.spatial}%` : '关闭'}
              onChange={(v) => onChange({ spatial: v })}
              onReset={() => onChange({ spatial: 0 })}
            defaultValue={0}
            />
          </div>
        </div>

        {/* 混响 */}
        <div className={CARD}>
          <div className="flex items-center justify-between">
            <div className={CARD_TITLE + ' !mb-0'}>混响</div>
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-semibold tabular-nums text-white/45">
                {tone.reverbMix > 0 ? `${tone.reverbMix}% 湿声` : '关闭'}
              </span>
              <GroupReset onClick={resetReverb} active={reverbActive} title="复原混响" />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-1.5 mt-2">
            {REVERB_TYPE_OPTIONS.map((o) => (
              <button
                key={o.id}
                onClick={() => onChange({ reverbType: o.id, reverbMix: tone.reverbMix > 0 ? tone.reverbMix : 25 })}
                title={`${o.hint}${tone.reverbMix > 0 ? '' : '（点击同时开启 25% 湿声）'}`}
                className={`${CHIP} ${tone.reverbType === o.id && tone.reverbMix > 0 ? CHIP_ON : CHIP_OFF}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="space-y-1 mt-1.5">
            <SliderRow
              label="湿声量"
              value={tone.reverbMix}
              min={0}
              max={60}
              step={5}
              display={tone.reverbMix > 0 ? `${tone.reverbMix}%` : '关闭'}
              onChange={(v) => onChange({ reverbMix: v })}
              onReset={() => onChange({ reverbMix: 0 })}
            defaultValue={0}
            />
            <SliderRow
              label="空间大小"
              value={tone.reverbSize}
              min={0}
              max={100}
              step={5}
              display={`${tone.reverbSize}%`}
              onChange={(v) => onChange({ reverbSize: v })}
              onReset={() => onChange({ reverbSize: 50 })}
            defaultValue={50}
            />
          </div>
        </div>

        {/* 蝰蛇音效 */}
        <div
          ref={viperRef}
          className={`rounded-[16px] border px-3.5 py-2 transition-colors ${
            tone.viperEnabled
              ? 'bg-gradient-to-br from-[#ffb36b]/14 via-white/[0.05] to-[#5eead4]/12 border-white/18'
              : 'bg-white/[0.045] border-white/[0.07]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Sparkles className={`w-3.5 h-3.5 shrink-0 ${tone.viperEnabled ? 'text-[#ffd9a8]' : 'text-white/55'}`} />
                <span className="text-[12.5px] font-semibold text-white/92 truncate">接入蝰蛇音效</span>
                <span className="shrink-0 px-1.5 py-[1px] rounded-full bg-white/10 border border-white/14 text-[9.5px] font-bold text-white/62 tracking-wide">
                  酷狗概念版
                </span>
              </div>
              <div className="text-[10.5px] font-medium text-white/42 mt-1 leading-snug">
                {tone.viperEnabled
                  ? `已接入 · ${viperPreset.label} · 强度 ${tone.viperAmount}%`
                  : '一键套用蝰蛇经典风格，本地重建音效链'}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <GroupReset onClick={resetViper} active={viperActive} title="复原蝰蛇音效" />
              <Toggle
                on={tone.viperEnabled}
                onClick={() => onChange({ viperEnabled: !tone.viperEnabled })}
                title={tone.viperEnabled ? '关闭蝰蛇音效' : '接入蝰蛇音效'}
              />
            </div>
          </div>
          {tone.viperEnabled && (
            <div className="mt-3 anim-pop">
              <div className="grid grid-cols-4 gap-1.5">
                {VIPER_STYLE_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => onChange({ viperStyle: o.id })}
                    title={o.hint}
                    className={`${CHIP} ${tone.viperStyle === o.id ? CHIP_ON : CHIP_OFF}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="mt-2 text-[10.5px] font-medium leading-snug text-white/48">{viperPreset.hint}</div>
              <div className="mt-2">
                <SliderRow
                  label="蝰蛇强度"
                  value={tone.viperAmount}
                  min={20}
                  max={100}
                  step={5}
                  display={`${tone.viperAmount}%`}
                  onChange={(v) => onChange({ viperAmount: v })}
                  onReset={() => onChange({ viperAmount: 60 })}
            defaultValue={60}
                />
              </div>
              <div className="mt-2 text-[10px] font-medium leading-relaxed text-white/30">
                在本地按蝰蛇经典风格重建的近似音效，非酷狗官方音效服务，无需登录即可使用；会与上方调音参数叠加生效。
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="mt-2 flex items-center gap-2 shrink-0">
        <button
          onClick={() => onViewChange('pro')}
          className="flex-1 h-8 rounded-[11px] bg-white/[0.06] border border-white/10 hover:bg-white/[0.12] flex items-center justify-between px-3.5 text-[12.5px] font-semibold text-white/85 transition"
        >
          <span className="flex items-center gap-1.5">
            <AudioLines className="w-4 h-4 text-white/65" />
            专业调音
            {proActive && <span className="w-1.5 h-1.5 rounded-full ok-dot" />}
          </span>
          <ChevronRight className="w-4 h-4 text-white/45" />
        </button>
        <button onClick={onClose} className="btn-accent h-8 px-5 rounded-[11px] text-[12.5px] font-bold">
          完成
        </button>
      </div>
    </div>
  );
};
