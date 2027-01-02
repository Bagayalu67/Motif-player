/**
 * 列表重排的 gap 插入逻辑（纯函数）：
 * 拖动排序时，把第 `from` 项移动到 `gap` 指定的「间隙」位置，而不是简单交换。
 * `gap` 表示目标项在最终列表中的下标；当 `from < gap` 时先减去 1，抵消移除自身造成的下标偏移。
 */
export function moveByGap<T>(list: T[], from: number, gap: number): T[] {
  if (from < 0 || from >= list.length) return list;
  let to = gap;
  if (from < to) to -= 1;
  to = Math.max(0, Math.min(list.length - 1, to));
  if (to === from) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
