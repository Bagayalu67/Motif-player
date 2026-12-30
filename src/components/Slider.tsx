import React, { useCallback, useRef, useState } from 'react';

interface SliderProps {
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** 悬停时在滑块上方显示的文字（例如时间 + 歌词预览） */
  getHoverLabel?: (value: number) => string;
  /** 进度条上方的小节点（例如歌曲高潮），点击可直接跳到对应时间 */
  markers?: ProgressMarker[];
}

export interface ProgressMarker {
  /** 节点对应时间（秒） */
  time: number;
  /** 高潮片段结束时间（秒），有值时会在轨道上画出高亮区间 */
  end?: number;
  label?: string;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const Slider: React.FC<SliderProps> = ({
  value,
  min = 0,
  max,
  onChange,
  className = '',
  trackClassName = 'h-[6px] bg-white/20',
  fillClassName = 'bg-white',
  disabled = false,
  ariaLabel,
  getHoverLabel,
  markers,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [hoverValue, setHoverValue] = useState<number | null>(null);

  const span = max - min;
  const pct = span > 0 ? clamp(((value - min) / span) * 100, 0, 100) : 0;

  const valueFromEvent = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
      return min + ratio * span;
    },
    [min, span]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onChange(valueFromEvent(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !dragging) return;
    onChange(valueFromEvent(e.clientX));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDragging(false);
    }
  };

  const handlePointerMoveHover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !getHoverLabel) return;
    setHoverValue(valueFromEvent(e.clientX));
    if (dragging) onChange(valueFromEvent(e.clientX));
  };

  const active = hovering || dragging;
  const hoverPct = hoverValue !== null && span > 0 ? clamp(((hoverValue - min) / span) * 100, 0, 100) : 0;
  const showTooltip = Boolean(getHoverLabel) && hovering && hoverValue !== null && !disabled;

  return (
    <div
      className={`relative flex items-center select-none ${disabled ? 'opacity-50' : 'cursor-pointer'} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={(e) => {
        handlePointerMove(e);
        handlePointerMoveHover(e);
      }}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => {
        setHovering(false);
        setHoverValue(null);
      }}
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div ref={trackRef} className={`relative w-full rounded-full overflow-hidden ${trackClassName}`}>
        <div
          className={`absolute left-0 top-0 h-full rounded-full ${fillClassName}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {/* 高潮节点：嵌在进度条里的小圆点，点击即跳到该时间 */}
      {(markers || []).map((m, i) => {
        if (max <= 0 || m.time < 0 || m.time > max) return null;
        const mp = clamp((m.time / max) * 100, 0, 100);
        const active = value >= m.time - 0.4 && (m.end === undefined || value <= m.end + 0.4);
        return (
          <button
            key={`marker-${i}`}
            type="button"
            className="absolute z-20 -translate-x-1/2 -translate-y-1/2 w-[10px] h-[10px] flex items-center justify-center pointer-events-auto"
            style={{ left: `${mp}%`, top: '50%' }}
            title={`${m.label || '高潮'} · ${Math.floor(m.time / 60)}:${String(Math.floor(m.time % 60)).padStart(2, '0')}${m.end ? ` - ${Math.floor(m.end / 60)}:${String(Math.floor(m.end % 60)).padStart(2, '0')}` : ''}（点击跳转）`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (!disabled) onChange(m.time);
            }}
          >
            <span
              className={`block w-[5px] h-[5px] rounded-full shadow-[0_0_0_1px_rgba(0,0,0,0.3)] transition-colors ${
                active ? 'bg-[#ffd08a]' : 'bg-white/85 hover:bg-white'
              }`}
            />
          </button>
        );
      })}
      {showTooltip && getHoverLabel && hoverValue !== null && (
        <div
          className="slider-tip pointer-events-none absolute bottom-[calc(100%+8px)] z-30 max-w-[340px] truncate rounded-full border px-3 py-1 text-[11.5px] font-semibold shadow-xl"
          style={{ left: `${hoverPct}%`, transform: `translateX(-${Math.round(hoverPct)}%)` }}
        >
          {getHoverLabel(hoverValue)}
        </div>
      )}
      <div
        className="absolute rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-150 pointer-events-none"
        style={{
          left: `${pct}%`,
          width: 14,
          height: 14,
          transform: `translate(-50%, -50%) scale(${active ? 1 : 0})`,
          top: '50%',
        }}
      />
    </div>
  );
};
