/**
 * 解析单区间 HTTP Range 请求头（bytes=N-M / bytes=N- / bytes=-N）。
 * 返回闭区间 { start, end }（已按资源大小夹紧）；请求头非法或区间无法满足时返回 null。
 * 本地媒体协议（localmedia://）与酷狗音频代理（kgmedia://）共用，避免两处各写一遍解析逻辑。
 */
function parseByteRange(header, size) {
  const total = Number(size);
  if (!Number.isFinite(total) || total <= 0) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m) return null;
  let start = 0;
  let end = total - 1;
  if (m[1] === '') {
    const suffix = Number(m[2]) || 0;
    start = suffix > 0 ? Math.max(0, total - suffix) : total;
  } else {
    start = Number(m[1]);
    if (m[2] !== '') end = Math.min(Number(m[2]), total - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) return null;
  return { start, end };
}

module.exports = { parseByteRange };
