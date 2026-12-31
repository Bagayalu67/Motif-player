import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';
import { hashGradient } from '../services/kugou';
import { log } from '../services/logger';

interface AlbumArtProps {
  src?: string;
  /** 备用封面地址：主地址加载失败时依次尝试 */
  fallbackSrcs?: string[];
  seed?: string;
  className?: string;
  iconClassName?: string;
  alt?: string;
}

function swapProtocol(url: string) {
  if (/^https:\/\//i.test(url)) return url.replace(/^https:/i, 'http:');
  if (/^http:\/\//i.test(url)) return url.replace(/^http:/i, 'https:');
  return url;
}

// 会话级「已成功加载」封面 URL 缓存：只保存 URL 字符串（上限 600 条，内存开销可忽略）。
// 切换页面 / 进入全屏播放页 / 搜索时组件会重新挂载，之前已经加载并解码过的封面直接从缓存命中按可见态渲染，
// 不再先闪一块渐变色占位再淡入；同时依赖 Chromium 自身的内存图像缓存，不额外持有位图。
const READY_URLS = new Set<string>();
const READY_LIMIT = 600;
function rememberReady(url?: string) {
  if (!url) return;
  if (READY_URLS.has(url)) {
    // 刷新最近使用顺序（LRU）
    READY_URLS.delete(url);
    READY_URLS.add(url);
    return;
  }
  READY_URLS.add(url);
  if (READY_URLS.size > READY_LIMIT) {
    const oldest = READY_URLS.values().next().value;
    if (oldest) READY_URLS.delete(oldest);
  }
}
function isRemembered(url?: string) {
  return Boolean(url && READY_URLS.has(url));
}

const preloading = new Set<string>();
/** 预加载并记住一张封面：画报重排时新换上的封面可直接显示，不再先出现占位色块或缺席 */
export function preloadAlbumArt(url?: string) {
  if (!url || READY_URLS.has(url) || preloading.has(url)) return;
  preloading.add(url);
  const img = new Image();
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.onload = () => {
    preloading.delete(url);
    if (img.naturalWidth > 0) rememberReady(url);
  };
  img.onerror = () => {
    preloading.delete(url);
  };
  img.src = url;
}

export const AlbumArt: React.FC<AlbumArtProps> = ({
  src,
  fallbackSrcs,
  seed = 'sonify',
  className = '',
  iconClassName = 'w-1/3 h-1/3',
  alt = '',
}) => {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  // 记录「已成功加载的 URL」而不是布尔值：是否可见由 loadedSrc === current 推导，
  // 这样缓存命中时 load 事件早于副作用执行也不会被重置回透明（v0.6.0 修复封面消失）。
  const [loadedSrc, setLoadedSrc] = useState('');
  const [c1, c2] = hashGradient(seed || 'sonify');
  const imgRef = useRef<HTMLImageElement | null>(null);
  const logStateRef = useRef<{ key: string; firstError: boolean; finalError: boolean }>({
    key: '',
    firstError: false,
    finalError: false,
  });

  const srcKey = `${src || ''}|${(fallbackSrcs || []).join(',')}`;
  const prevKeyRef = useRef(srcKey);
  // 渲染阶段同步重置（而不是放进 useEffect）：避免旧歌曲的重试轮次/失败状态在新歌曲首帧生效，
  // 也避免 reset 晚于缓存图片的 onLoad 触发。
  if (prevKeyRef.current !== srcKey) {
    prevKeyRef.current = srcKey;
    if (attempt !== 0) setAttempt(0);
    if (failed) setFailed(false);
  }

  // 尝试顺序：直连（https / http 两种协议）→ 同候选走 kgmedia 图片代理（主进程带磁盘缓存与重试）
  // → 再整体重试一遍，尽量扛住 CDN 偶发抽风或 https 证书/链路异常。
  const plan = useMemo(() => {
    const uniq = Array.from(new Set([src, ...(fallbackSrcs || [])].filter((u): u is string => Boolean(u))));
    const direct: string[] = [];
    for (const u of uniq) {
      direct.push(u);
      const alt = swapProtocol(u);
      if (alt !== u) direct.push(alt);
    }
    const proxied = direct.map((u) => `kgmedia://image/?url=${encodeURIComponent(u)}`);
    return [...direct, ...proxied, ...direct, ...proxied];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey]);

  const current = !failed && plan.length ? plan[Math.min(attempt, plan.length - 1)] : undefined;
  // 本会话此前已成功加载过的 URL：首帧就按可见态渲染，避免页面切换时闪渐变色块
  const loaded = Boolean(current) && (loadedSrc === current || isRemembered(current));

  // 换封面时的交叉淡入：把上一张已显示的封面垫在底层，新图加载完成后 200ms 淡入覆盖其上，
  // 过渡结束再撤掉底层——避免旧图消失后先露占位色块再淡入的「闪一下」
  const lastShownRef = useRef('');
  const prevCurrentRef = useRef<string | undefined>(undefined);
  const [underSrc, setUnderSrc] = useState('');
  useLayoutEffect(() => {
    if (current && prevCurrentRef.current && prevCurrentRef.current !== current) {
      const prevShown = lastShownRef.current;
      if (prevShown && prevShown !== current) setUnderSrc(prevShown);
    }
    prevCurrentRef.current = current;
  }, [current]);
  useEffect(() => {
    if (!loaded || !current) return;
    lastShownRef.current = current;
    if (!underSrc) return;
    const timer = window.setTimeout(() => setUnderSrc(''), 240);
    return () => window.clearTimeout(timer);
  }, [loaded, current, underSrc]);

  const markLoaded = (url?: string) => {
    if (!url) return;
    rememberReady(url);
    setLoadedSrc((prev) => (prev === url ? prev : url));
  };

  // 缓存命中时浏览器可能在 React 挂好监听前就完成了解码（complete=true 但不再派发 load），
  // 这里在每次切换 URL 后主动检查一次，作为 onLoad 的兜底。
  // 用 useLayoutEffect 在首帧绘制前同步标记，缓存命中时不会先画出渐变色占位。
  useLayoutEffect(() => {
    if (!current) return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) markLoaded(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    if (!current) return;
    // 再补一次宏任务检查，覆盖「同一帧内刚开始读缓存」的边界情况
    const timer = window.setTimeout(() => {
      const el = imgRef.current;
      if (el && el.complete && el.naturalWidth > 0) markLoaded(current);
    }, 80);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const retryTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
    },
    [],
  );

  // 网络恢复时立即重试，不必等下一个退避周期
  useEffect(() => {
    const onOnline = () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      setAttempt(0);
      setFailed(false);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const handleError = () => {
    const state = logStateRef.current;
    if (state.key !== srcKey) {
      logStateRef.current = { key: srcKey, firstError: false, finalError: false };
    }
    const ls = logStateRef.current;
    const failing = current || '';
    // 已失效的地址从会话缓存中剔除，避免下次挂载仍把它当作「已加载」
    if (failing) READY_URLS.delete(failing);
    if (!ls.firstError) {
      ls.firstError = true;
      log.warn('cover', 'image load failed, trying fallbacks', {
        url: failing.slice(0, 180),
        candidates: plan.length,
      });
    }
    if (attempt + 1 < plan.length) {
      const wrapping = attempt >= plan.length / 2 - 1;
      const next = attempt + 1;
      if (wrapping) {
        // brief pause before retrying after a full pass (network hiccup)
        if (retryTimer.current) window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => setAttempt((a) => (a === attempt ? next : a)), 700);
      } else {
        // 代理尝试失败时给主进程重试留一点间隔
        const nextIsProxy = plan[next]?.startsWith('kgmedia://');
        if (nextIsProxy) {
          retryTimer.current = window.setTimeout(() => setAttempt((a) => (a === attempt ? next : a)), 160);
        } else {
          setAttempt(next);
        }
      }
    } else {
      // Keep trying in the background: the image CDN occasionally drops a request while
      // playing, and a permanently failed cover is much worse than a quiet retry loop.
      if (!ls.finalError) {
        ls.finalError = true;
        log.error('cover', 'all cover sources failed; will retry in background', {
          url: (src || '').slice(0, 180),
          candidates: plan.length,
        });
      }
      setFailed(true);
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      retryTimer.current = window.setTimeout(() => {
        setAttempt(0);
        setFailed(false);
      }, 3200);
    }
  };

  return (
    <div
      className={`relative overflow-hidden transform-gpu ${loaded ? '' : 'bg-white/[0.06]'} ${className}`}
      // 封面加载完成后不再画渐变色兜底底：圆角处 img 抗锯齿会与父层背景混合，
      // 亮色渐变会在圆角弧线上透出一圈浅色锯齿边；背景去掉后只与页面底色自然融合。
      style={loaded ? undefined : { backgroundImage: `linear-gradient(140deg, ${c1} 0%, ${c2} 100%)` }}
    >
      {underSrc && underSrc !== current && (
        <img
          src={underSrc}
          alt=""
          aria-hidden
          draggable={false}
          referrerPolicy="no-referrer"
          style={{ borderRadius: 'inherit' }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {current && (
        <img
          key={current}
          ref={imgRef}
          src={current}
          alt={alt}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => markLoaded(current)}
          onError={handleError}
          style={{ borderRadius: 'inherit' }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {!current && (
        <div className="absolute inset-0 flex items-center justify-center text-white/70">
          <Music2 className={iconClassName} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
};
