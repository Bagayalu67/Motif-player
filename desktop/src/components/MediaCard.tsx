import React from 'react';
import { Play } from 'lucide-react';
import { AlbumArt } from './AlbumArt';

interface MediaCardProps {
  id: string;
  title: string;
  subtitle?: string;
  coverUrl?: string;
  badge?: string;
  onOpen: () => void;
  onPlay?: () => void;
  /** overlay：标题叠在封面底部渐变上（Apple Music 主页横排大卡）；below：封面下放标题（资料库网格） */
  variant?: 'below' | 'overlay';
  /** 跨页共享元素 key（默认 m:<id>）：与集合页头图 data-vt-shared 匹配，切页时封面平滑过渡 */
  vtKey?: string;
}

export const MediaCard: React.FC<MediaCardProps> = ({ id, title, subtitle, coverUrl, badge, onOpen, onPlay, variant = 'below', vtKey }) => {
  const sharedKey = `m:${vtKey ?? id}`;
  if (variant === 'overlay') {
    return (
      <div
        data-vt-key={sharedKey}
        data-vt-shared={sharedKey}
        className="group keep-white relative aspect-[4/3] rounded-[12px] overflow-hidden cursor-pointer select-none"
        onClick={onOpen}
      >
        <AlbumArt
          src={coverUrl}
          seed={id}
          className="absolute inset-0 w-full h-full rounded-[inherit] transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          iconClassName="w-9 h-9"
        />
        <div className="absolute inset-0 transform-gpu bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        {badge && (
          <span className="absolute top-2.5 left-2.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/40 backdrop-blur-md border border-white/10 text-white/90">
            {badge}
          </span>
        )}
        {onPlay && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            className="absolute right-2.5 top-2.5 w-8 h-8 rounded-full bg-white text-black flex items-center justify-center opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200 hover:scale-105"
            title="播放"
          >
            <Play className="w-3.5 h-3.5 fill-current translate-x-[1px]" />
          </button>
        )}
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="text-[13.5px] font-bold tracking-[-0.01em] text-white leading-snug line-clamp-2 text-shadow-soft">{title}</div>
          {subtitle && <div className="text-[10.5px] text-white/62 truncate mt-1">{subtitle}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="group cursor-pointer select-none" onClick={onOpen} data-vt-key={sharedKey}>
      <div data-vt-shared={sharedKey} className="relative aspect-square rounded-[12px] overflow-hidden">
        <AlbumArt
          src={coverUrl}
          seed={id}
          className="w-full h-full rounded-[inherit] transition-transform duration-500 ease-out group-hover:scale-[1.04]"
          iconClassName="w-10 h-10"
        />
        {badge && (
          <span className="keep-white absolute top-2.5 left-2.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/45 backdrop-blur-md text-white/90">
            {badge}
          </span>
        )}
        {onPlay && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            className="absolute right-2.5 bottom-2.5 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 hover:scale-105"
            title="播放"
          >
            <Play className="w-4 h-4 fill-current translate-x-[1px]" />
          </button>
        )}
      </div>
      <div className="mt-2.5 px-0.5">
        <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-white/95 leading-snug line-clamp-2 group-hover:text-white transition-colors">
          {title}
        </div>
        {subtitle && <div className="text-[11.5px] text-white/45 mt-0.5 truncate">{subtitle}</div>}
      </div>
    </div>
  );
};
