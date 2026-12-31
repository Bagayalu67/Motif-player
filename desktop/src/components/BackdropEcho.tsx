import React, { useEffect, useRef, useState } from 'react';

interface BackdropEchoProps {
  src?: string;
}

interface Slot {
  key: number;
  src: string;
}

/**
 * 背景封面底图：双图层交叉淡入。
 * - 两个图层常驻，换歌时新图层在上层淡入（0.9s，与氛围取色同节奏）；
 * - 旧图层保持不透明垫在下面，等新图层完全到位后再淡出，中途不会因两张半透明叠在一起而变暗；
 * - 不再依赖无效的 background-image 过渡，也不再一帧硬切。
 */
export const BackdropEcho: React.FC<BackdropEchoProps> = ({ src }) => {
  const [slots, setSlots] = useState<{ a: Slot | null; b: Slot | null; front: 'a' | 'b' }>(() => ({
    a: src ? { key: 1, src } : null,
    b: null,
    front: 'a',
  }));
  const keyRef = useRef(1);
  const prevSrcRef = useRef<string | undefined>(src);

  useEffect(() => {
    if (src === prevSrcRef.current) return;
    prevSrcRef.current = src;
    setSlots((prev) => {
      if (!src) return { ...prev, front: prev.front === 'a' ? 'b' : 'a' };
      const key = ++keyRef.current;
      // 新封面写入当前「背面」图层，再把它切到前台（is-on），原前台变成 is-out 稍后淡出
      return prev.front === 'a'
        ? { a: prev.a, b: { key, src }, front: 'b' }
        : { a: { key, src }, b: prev.b, front: 'a' };
    });
  }, [src]);

  if (!src) return null;

  return (
    <div className="backdrop-cover-echo">
      {(['a', 'b'] as const).map((name) => {
        const slot = slots[name];
        const isFront = slots.front === name;
        const cls = !slot ? '' : isFront ? ' is-on' : ' is-out';
        return (
          <div
            key={name}
            className={`backdrop-echo-layer${cls}`}
            style={
              slot
                ? {
                    backgroundImage: `url("${slot.src}"), url("kgmedia://image/?url=${encodeURIComponent(slot.src)}")`,
                  }
                : undefined
            }
          />
        );
      })}
    </div>
  );
};
