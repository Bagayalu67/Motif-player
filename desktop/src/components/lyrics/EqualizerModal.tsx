import React, { useEffect, useRef, useState } from 'react';
import { Plus, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import {
  CustomEqPreset,
  EQ_FREQUENCIES,
  EQ_PRESETS,
  EqualizerState,
  getCustomEqPresets,
  setCustomEqPresets,
} from '../../services/storage';
import { ModalShell } from './ModalShell';

interface EqualizerModalProps {
  open: boolean;
  onClose: () => void;
  equalizer: EqualizerState;
  onChange: (next: EqualizerState) => void;
}

const FREQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'];

/** 圆润竖向滑条：胶囊轨道 + 白色圆形滑块，从 0 dB 中线向上/向下填充（替代原生竖排 range 的方头灰条） */
const VSlider: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  ariaLabel?: string;
}> = ({ value, min, max, step = 1, onChange, ariaLabel }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const pct = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const valueFromY = (clientY: number) => {
    const el = ref.current;
    if (!el) return value;
    const r = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, 1 - (clientY - r.top) / r.height));
    const raw = min + ratio * (max - min);
    return Math.min(max, Math.max(min, Math.round(raw / step) * step));
  };
  const fillBottom = Math.min(pct, 0.5) * 100;
  const fillHeight = Math.abs(pct - 0.5) * 100;
  return (
    <div
      ref={ref}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(true);
        onChange(valueFromY(e.clientY));
      }}
      onPointerMove={(e) => {
        if (drag) onChange(valueFromY(e.clientY));
      }}
      onPointerUp={(e) => {
        if (drag) {
          e.currentTarget.releasePointerCapture(e.pointerId);
          setDrag(false);
        }
      }}
      onPointerCancel={() => setDrag(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(Math.min(max, value + step));
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
          e.preventDefault();
          onChange(Math.max(min, value - step));
        }
      }}
      className="group relative h-[136px] w-[34px] flex items-center justify-center cursor-pointer select-none touch-none outline-none"
    >
      <div className="relative w-[6px] h-full rounded-full bg-white/20">
        <div
          className="absolute inset-x-0 rounded-full bg-white"
          style={{ bottom: `${fillBottom}%`, height: `${fillHeight}%` }}
        />
      </div>
      <div
        className={`absolute left-1/2 w-[14px] h-[14px] rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.45)] pointer-events-none transition-opacity duration-150 ${
          drag ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
        style={{
          top: `${(1 - pct) * 100}%`,
          transform: `translate(-50%, -50%) scale(${drag ? 1.12 : 1})`,
          transition: drag ? 'none' : 'top 0.06s linear, transform 0.15s ease',
        }}
      />
    </div>
  );
};

export const EqualizerModal: React.FC<EqualizerModalProps> = ({ open, onClose, equalizer, onChange }) => {
  const [customPresets, setCustomPresets] = useState<CustomEqPreset[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingName, setSavingName] = useState('');

  useEffect(() => {
    if (open) setCustomPresets(getCustomEqPresets());
    else {
      setSaving(false);
      setSavingName('');
    }
  }, [open]);

  const applyCustom = (p: CustomEqPreset) => {
    onChange({ enabled: true, preset: p.id, gains: [...p.gains] });
  };

  const saveCurrentAsPreset = () => {
    const label = savingName.trim().slice(0, 16) || `自定义 ${customPresets.length + 1}`;
    const preset: CustomEqPreset = {
      id: `u${Date.now().toString(36)}`,
      label,
      gains: equalizer.gains.map((g) => Math.round(Math.max(-12, Math.min(12, g || 0)))),
    };
    const next = [...customPresets, preset].slice(-20);
    setCustomPresets(next);
    setCustomEqPresets(next);
    onChange({ enabled: true, preset: preset.id, gains: [...preset.gains] });
    setSaving(false);
    setSavingName('');
  };

  const deleteCustom = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    setCustomEqPresets(next);
    if (equalizer.preset === id) onChange({ ...equalizer, preset: 'custom' });
  };

  const toggle = () => {
    if (!equalizer.enabled) {
      const flat = equalizer.gains.every((g) => Math.abs(g) < 0.01);
      if (flat) {
        const pop = EQ_PRESETS.find((p) => p.id === 'pop')!;
        onChange({ enabled: true, preset: pop.id, gains: [...pop.gains] });
        return;
      }
      onChange({ ...equalizer, enabled: true });
    } else {
      onChange({ ...equalizer, enabled: false });
    }
  };

  const selectPreset = (id: string) => {
    const preset = EQ_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    onChange({ enabled: id !== 'flat' ? true : equalizer.enabled, preset: id, gains: [...preset.gains] });
  };

  const setBand = (index: number, value: number) => {
    const gains = equalizer.gains.map((g, i) => (i === index ? value : g));
    onChange({ enabled: true, preset: 'custom', gains });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      icon={<SlidersHorizontal className="w-[19px] h-[19px]" />}
      title="均衡器"
      subtitle="5 段图形均衡器，实时作用于当前播放"
      widthClass="w-[560px]"
    >
      {/* Enable switch */}
      <div className="flex items-center justify-between rounded-[18px] bg-white/[0.05] border border-white/10 px-4 h-[58px]">
        <div>
          <div className="text-[14.5px] font-semibold">启用均衡器</div>
          <div className="text-[12px] text-white/42 mt-0.5">{equalizer.enabled ? '均衡器已生效' : '当前为原声直通'}</div>
        </div>
        <button
          onClick={toggle}
          className={`relative w-[52px] h-[30px] rounded-full transition-colors duration-200 ${
            equalizer.enabled ? 'bg-[#30d158]' : 'bg-white/18'
          }`}
          title={equalizer.enabled ? '关闭均衡器' : '开启均衡器'}
        >
          <span
            className={`absolute top-[3px] w-[24px] h-[24px] rounded-full bg-white shadow-md transition-all duration-200 ${
              equalizer.enabled ? 'left-[25px]' : 'left-[3px]'
            }`}
          />
        </button>
      </div>

      {/* Presets */}
      <div className="mt-5">
        <div className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-white/38 mb-2.5">预设</div>
        <div className="grid grid-cols-4 gap-2">
          {EQ_PRESETS.map((p) => {
            const active = equalizer.preset === p.id;
            return (
              <button
                key={p.id}
                onClick={() => selectPreset(p.id)}
                className={`h-10 rounded-[13px] text-[13px] font-semibold border transition-all ${
                  active
                    ? 'bg-white text-[#0a0a0c] border-white shadow-[0_8px_20px_rgba(0,0,0,0.3)]'
                    : 'bg-white/[0.06] text-white/75 border-white/10 hover:bg-white/[0.12] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom presets */}
      <div className="mt-4">
        <div className="flex items-center justify-between mb-2.5">
          <div className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-white/38">我的预设</div>
          <button
            type="button"
            onClick={() => setSaving((v) => !v)}
            className="chip h-7 px-2.5 text-[11.5px] hover:!bg-white/20"
            title="把当前均衡器调节保存为预设"
          >
            <Plus className="w-3 h-3" />
            保存当前
          </button>
        </div>
        {saving ? (
          <div className="mb-2 flex items-center gap-2">
            <input
              autoFocus
              value={savingName}
              onChange={(e) => setSavingName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveCurrentAsPreset();
                if (e.key === 'Escape') setSaving(false);
              }}
              maxLength={16}
              placeholder={`自定义 ${customPresets.length + 1}（回车保存）`}
              className="flex-1 h-9 rounded-[12px] bg-white/[0.07] border border-white/12 px-3 text-[12.5px] text-white placeholder:text-white/30 outline-none focus:border-white/30"
            />
            <button
              type="button"
              onClick={saveCurrentAsPreset}
              className="chip h-9 px-3 text-[12px] justify-center hover:!bg-white/20"
            >
              保存
            </button>
          </div>
        ) : null}
        {customPresets.length ? (
          <div className="flex flex-wrap gap-2">
            {customPresets.map((p) => {
              const active = equalizer.preset === p.id;
              return (
                <div
                  key={p.id}
                  className={`group flex items-center gap-1 h-9 pl-3 pr-1.5 rounded-[13px] border transition-all ${
                    active
                      ? 'bg-white text-[#0a0a0c] border-white shadow-[0_8px_20px_rgba(0,0,0,0.3)]'
                      : 'bg-white/[0.06] text-white/75 border-white/10 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  <button type="button" onClick={() => applyCustom(p)} className="text-[12.5px] font-semibold">
                    {p.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteCustom(p.id)}
                    title="删除这个预设"
                    className={`w-5 h-5 flex items-center justify-center rounded-full transition-colors ${
                      active ? 'hover:bg-black/10 text-black/50' : 'hover:bg-white/15 text-white/40 hover:text-white'
                    }`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-[11.5px] text-white/30">
            调好各频段后点「保存当前」，以后可以一键切回这套曲线。
          </div>
        )}
      </div>

      {/* Bands */}
      <div className="mt-6 rounded-[20px] bg-white/[0.04] border border-white/10 px-4 pt-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          {EQ_FREQUENCIES.map((freq, i) => {
            const g = equalizer.gains[i] || 0;
            return (
              <div key={freq} className="flex-1 flex flex-col items-center gap-2.5">
                <div className="flex items-center justify-center gap-1 h-[18px]">
                  <span className="text-[12px] font-semibold tabular-nums text-white/80 w-12 text-center">
                    {g > 0 ? `+${g}` : g} dB
                  </span>
                  <button
                    type="button"
                    onClick={() => setBand(i, 0)}
                    disabled={g === 0}
                    title={g === 0 ? '已是默认值' : `复原 ${FREQ_LABELS[i]} 增益`}
                    className={`icon-btn w-[20px] h-[20px] shrink-0 transition-opacity ${
                      g === 0 ? 'opacity-25' : 'opacity-60 hover:opacity-100'
                    }`}
                  >
                    <RotateCcw className="w-[11px] h-[11px]" />
                  </button>
                </div>
                <div className="h-[136px] flex items-center justify-center">
                  <VSlider
                    value={g}
                    min={-12}
                    max={12}
                    step={1}
                    onChange={(v) => setBand(i, v)}
                    ariaLabel={`${FREQ_LABELS[i]} 增益`}
                  />
                </div>
                <div className="text-[11.5px] font-medium text-white/45 tabular-nums">{FREQ_LABELS[i]}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between">
        <button
          onClick={() => onChange({ ...equalizer, enabled: equalizer.enabled, preset: 'flat', gains: [0, 0, 0, 0, 0] })}
          className="chip h-10 px-4 text-[13px]"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置为原声
        </button>
        <button onClick={onClose} className="btn-accent h-10 px-6 rounded-full text-[13.5px] font-bold">
          完成
        </button>
      </div>
    </ModalShell>
  );
};
