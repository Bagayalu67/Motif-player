/**
 * 窗口位置 / 大小的纯几何计算（不依赖 Electron，便于单测）。
 */

/**
 * 保证窗口 bounds 至少有一部分（横向 ≥160px、纵向 ≥80px）落在某块屏幕的工作区内；
 * 否则把窗口回收（夹紧尺寸后居中）到主屏工作区。显示器被拔掉、分辨率变化时依赖这个兜底。
 */
function fitBoundsIntoWorkAreas(bounds, workAreas, primaryArea) {
  const visible = (workAreas || []).some((a) => {
    const ix = Math.min(bounds.x + bounds.width, a.x + a.width) - Math.max(bounds.x, a.x);
    const iy = Math.min(bounds.y + bounds.height, a.y + a.height) - Math.max(bounds.y, a.y);
    return ix >= 160 && iy >= 80;
  });
  if (visible) return bounds;
  const area = primaryArea || (workAreas && workAreas[0]) || { x: 0, y: 0, width: 1360, height: 860 };
  const width = Math.min(Math.max(bounds.width, 1080), area.width);
  const height = Math.min(Math.max(bounds.height, 720), area.height);
  return {
    width,
    height,
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
  };
}

module.exports = { fitBoundsIntoWorkAreas };
