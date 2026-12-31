import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  desc?: React.ReactNode;
  /** 底部操作按钮（统一 h-9） */
  children?: React.ReactNode;
  /** 强调图标（品牌渐变圆，用于登录等主行动） */
  accent?: boolean;
}

/**
 * 所有页面共用的空状态面板：lg-edge 圆角 28、最小高 420、64px 圆形图标、20px 标题、13.5px 描述。
 * 各页面的空状态 / 登录引导统一使用它，保证同一模块的形状与大小严格一致。
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, desc, children, accent = false }) => (
  <div className="empty-panel lg lg-edge" data-empty-panel>
    <div className={`empty-icon${accent ? ' is-accent' : ''}`}>
      <Icon className="w-7 h-7" strokeWidth={accent ? 2.1 : 1.9} />
    </div>
    <div className="empty-title">{title}</div>
    {desc ? <div className="empty-desc">{desc}</div> : null}
    {children ? <div className="empty-actions">{children}</div> : null}
  </div>
);
