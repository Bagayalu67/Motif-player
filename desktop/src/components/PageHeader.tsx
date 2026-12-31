import React, { createContext, useContext, useLayoutEffect } from 'react';
import type { LucideIcon } from 'lucide-react';

/** 吸顶后的顶栏标题：图标（与页头徽章同一底色）+ 标题文本 */
export interface DockTitle {
  title: string;
  /** 首页 / 搜索 / 一起听 这三页不带头图，吸顶标题只显示文字 */
  icon?: LucideIcon;
  iconBg?: string;
}

/** App 提供：页头挂载时把吸顶标题登记给顶栏 */
export const DockTitleContext = createContext<React.Dispatch<React.SetStateAction<DockTitle | null>> | null>(null);

/** 登记 / 注销「吸顶标题」（布局阶段同步执行；切页时旧页注销、新页登记在同一帧完成） */
export function useDockTitle(title: string, icon?: LucideIcon, iconBg?: string): void {
  const setDock = useContext(DockTitleContext);
  useLayoutEffect(() => {
    setDock?.({ title, icon, iconBg });
    return () => setDock?.(null);
  }, [setDock, title, icon, iconBg]);
}

export interface PageHeaderProps {
  /** 页头徽章里的图标（lucide 组件）；首页 / 搜索 / 一起听不传，不显示大图标（标题仍占同一行高，位置不变） */
  icon?: LucideIcon;
  /** 自定义图标图片（与侧栏同款，如 我喜欢 / 资料库 / 本地音乐），传入时替代 lucide 图标与底色 */
  iconSrc?: string;
  /** 徽章底色（渐变 / 纯色）；尺寸（48px / 圆角 16px）与阴影由 .page-hero-art 统一 */
  iconBg?: string;
  title: string;
  subtitle?: React.ReactNode;
  /** 右侧操作区（按钮统一 h-9，底边与副标题对齐） */
  actions?: React.ReactNode;
}

/**
 * 所有侧栏页面共用的页头：图标徽章 48 / 标题 32–36 / 副标题 13 / 固定总高 100px（含下边距 20）。
 * 滚动时由 CSS（--hero-p / --hero-art）驱动收拢：标题先缩进顶栏，徽章（头图）慢半拍、像收伞一样先收到一半停一下再收到底。
 */
export const PageHeader: React.FC<PageHeaderProps> = ({ icon: Icon, iconSrc, iconBg, title, subtitle, actions }) => {
  useDockTitle(title, iconSrc ? undefined : Icon, iconSrc ? undefined : iconBg);
  return (
    <div className={`page-hero${subtitle ? ' has-sub' : ''}`} data-page-hero>
      <div className="page-hero-row">
        <div className="page-hero-main">
          <div className="page-hero-idrow">
            {iconSrc ? (
              <img src={iconSrc} alt="" draggable={false} className="page-hero-art page-hero-art-img" data-hero-art />
            ) : Icon ? (
              <div className={`page-hero-art ${iconBg || ''}`} data-hero-art>
                <Icon className="w-6 h-6 text-white" strokeWidth={2} />
              </div>
            ) : null}
            <h1 className="page-hero-title">{title}</h1>
          </div>
          {subtitle ? <div className="page-hero-sub">{subtitle}</div> : null}
        </div>
        {actions ? <div className="page-hero-actions">{actions}</div> : null}
      </div>
    </div>
  );
};
