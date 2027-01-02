const { fitBoundsIntoWorkAreas } = require('../lib/window-bounds.cjs');

const primary = { x: 0, y: 0, width: 1920, height: 1040 };

describe('fitBoundsIntoWorkAreas', () => {
  it('完全落在屏幕内的窗口原样返回', () => {
    const bounds = { x: 100, y: 80, width: 1280, height: 800 };
    expect(fitBoundsIntoWorkAreas(bounds, [primary], primary)).toBe(bounds);
  });

  it('只露出一小条的窗口会被回收居中', () => {
    const bounds = { x: 1900, y: 300, width: 1200, height: 800 };
    const out = fitBoundsIntoWorkAreas(bounds, [primary], primary);
    expect(out).toEqual({ width: 1200, height: 800, x: 360, y: 120 });
  });

  it('窗口大于工作区时夹紧到工作区尺寸并居中', () => {
    const bounds = { x: -5000, y: -5000, width: 3000, height: 2000 };
    expect(fitBoundsIntoWorkAreas(bounds, [primary], primary)).toEqual({ width: 1920, height: 1040, x: 0, y: 0 });
  });

  it('过小的记录尺寸会被提升到最小可用尺寸（1080×720）', () => {
    const bounds = { x: 5000, y: 5000, width: 900, height: 600 };
    const out = fitBoundsIntoWorkAreas(bounds, [primary], primary);
    expect(out.width).toBe(1080);
    expect(out.height).toBe(720);
  });

  it('位于副屏的窗口不被移动', () => {
    const secondary = { x: 1920, y: 0, width: 1920, height: 1040 };
    const bounds = { x: 2000, y: 100, width: 1200, height: 800 };
    expect(fitBoundsIntoWorkAreas(bounds, [primary, secondary], primary)).toBe(bounds);
  });
});
