// React 19 的 <style href precedence>（官方 liquid-glass 引擎通过它注入一次性样式）
// 在主项目的 React 18 类型下补充声明，避免改动 components/liquid-glass 内的原始文件。
import 'react';

declare module 'react' {
  interface StyleHTMLAttributes<T> {
    href?: string;
    precedence?: string;
  }
}
