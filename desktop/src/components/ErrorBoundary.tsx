import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import { log } from '../services/logger';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** 日志与文案里的作用域，如 'app' / 'page' */
  scope?: string;
  /** 出错时显示的标题 */
  title?: string;
  /** 变化时自动清空错误状态（例如切换页面后自动恢复） */
  resetKey?: string;
  /** 点击「返回首页」/「重试」之外的恢复回调 */
  onReset?: () => void;
  /** 页面级边界：渲染成紧凑卡片；根级边界：铺满整窗居中 */
  variant?: 'root' | 'page';
}

interface ErrorBoundaryState {
  error: Error | null;
  errorInfo: string;
}

/**
 * React 错误边界：捕获渲染期异常，避免单个组件出错导致整窗白屏。
 * - 根级（main.tsx）：整窗居中卡片，提供「重试」「重新加载」；
 * - 页面级（App 主内容区）：保留侧栏和播放条，只替换出错的那块内容，切页自动复位。
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, errorInfo: '' };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const scope = this.props.scope || 'ui';
    this.setState({ errorInfo: info && info.componentStack ? String(info.componentStack).slice(0, 800) : '' });
    log.error(scope, 'render error caught by boundary', {
      message: error && error.message ? error.message : String(error),
      stack: error && error.stack ? String(error.stack).slice(0, 1600) : undefined,
      componentStack: info && info.componentStack ? String(info.componentStack).slice(0, 1600) : undefined,
    });
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.reset();
    }
  }

  reset = () => {
    // 仅清空错误状态、重新挂载子树；不触发 onReset（那是「返回首页」的语义）
    this.setState({ error: null, errorInfo: '' });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const { scope = 'ui', title, variant = 'page', onReset } = this.props;
    const message = error.message || String(error) || '未知错误';
    const detail = this.state.errorInfo;

    if (variant === 'root') {
      return (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-6 app-shell text-white">
          <div className="lg w-full max-w-[460px] rounded-[20px] p-7 text-center">
            <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-[#ff5068]/15 text-[#ff5068] flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-[18px] font-semibold tracking-[-0.01em]">应用遇到了一点问题</h1>
            <p className="mt-2 text-[13px] leading-relaxed text-white/55 break-words">{message}</p>
            {detail && (
              <details className="mt-3 text-left">
                <summary className="cursor-pointer text-[12px] text-white/40 hover:text-white/65 select-none">查看错误详情</summary>
                <pre className="mt-2 max-h-40 overflow-auto rounded-[10px] bg-black/25 p-3 text-[11px] leading-relaxed text-white/50 whitespace-pre-wrap break-all">
                  {detail}
                </pre>
              </details>
            )}
            <div className="mt-5 flex items-center justify-center gap-2.5">
              <button
                onClick={this.reset}
                className="chip h-9 px-4 text-[13px] inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                重试
              </button>
              <button
                onClick={() => {
                  if (onReset) onReset();
                  window.location.reload();
                }}
                className="h-9 px-4 rounded-full text-[13px] font-semibold text-white bg-[#fa2d48] hover:bg-[#ff4058] transition inline-flex items-center gap-1.5"
              >
                <Home className="w-4 h-4" />
                重新加载
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-[320px] flex items-center justify-center p-6">
        <div className="w-full max-w-[400px] rounded-[18px] border border-white/10 bg-white/[0.04] p-6 text-center">
          <div className="mx-auto mb-3 w-10 h-10 rounded-full bg-[#ff5068]/15 text-[#ff5068] flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h2 className="text-[15px] font-semibold">{title || '这一部分出了点问题'}</h2>
          <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/50 break-words">{message}</p>
          <div className="mt-4 flex items-center justify-center gap-2.5">
            <button onClick={this.reset} className="chip h-8 px-4 text-[12.5px] inline-flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5" />
              重试
            </button>
            {onReset && (
              <button
                onClick={() => {
                  this.setState({ error: null, errorInfo: '' });
                  onReset();
                }}
                className="h-8 px-4 rounded-full text-[12.5px] font-semibold text-white bg-[#fa2d48] hover:bg-[#ff4058] transition inline-flex items-center gap-1.5"
              >
                <Home className="w-3.5 h-3.5" />
                返回首页
              </button>
            )}
          </div>
          <div className="mt-3 text-[11px] text-white/30">错误已记录到日志（{scope}）</div>
        </div>
      </div>
    );
  }
}
