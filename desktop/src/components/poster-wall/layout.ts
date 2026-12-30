export type Slot = { col: number; row: number; w: number; h: number }
export type Tile = { songId: string; col: number; row: number; w: number; h: number }
export type Cell = { c: number; r: number }

/**
 * 整幅「巨大海报」的网格：
 * - 屏幕只是海报上的一扇窗，窗宽约 visibleCols 格、窗高约 visibleRows 格（每格为正方形，约 220~250px）；
 * - 海报本身比屏幕大得多（横向多 7 格、纵向多 4 格），当前播放的 2×2 大封面可以落在 [minC..maxC] × [minR..maxR]
 *   的任意位置，并且无论落在哪里，把它的中心对齐屏幕中心时，屏幕四边都仍被海报完全覆盖。
 */
export interface PosterGrid {
  cols: number
  rows: number
  /** 单格边长（像素，正方形） */
  cell: number
  minC: number
  maxC: number
  minR: number
  maxR: number
}

export function computePosterGrid(vw: number, vh: number, zoom = 1): PosterGrid {
  const visibleCols = Math.min(9, Math.max(5, Math.round(vw / (235 * zoom))))
  const cell = vw / visibleCols
  const visibleRows = Math.min(6, Math.max(3, Math.round(vh / cell)))
  const cols = visibleCols + 7
  const rows = visibleRows + 4
  // 2×2 大封面占 [hc, hc+1] 列，中心 x = (hc+1)*cell；要求屏幕左右两侧都在海报范围内：
  // (hc+1)*cell >= vw/2 且 (cols - hc - 1)*cell >= vw/2
  const halfC = vw / (2 * cell)
  const halfR = vh / (2 * cell)
  const minC = Math.max(0, Math.ceil(halfC - 1))
  const maxC = Math.max(minC, Math.floor(cols - 1 - halfC))
  const minR = Math.max(0, Math.ceil(halfR - 1))
  const maxR = Math.max(minR, Math.floor(rows - 1 - halfR))
  return { cols, rows, cell, minC, maxC, minR, maxR }
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 稳定的坐标哈希：同一块拼贴位置（列/行/尺寸 + 种子）总是分到同一首歌，切换正在播放时海报其余部分保持不变 */
export function slotHash(col: number, row: number, w: number, h: number, seed: number): number {
  let x = (seed | 0) ^ Math.imul(col + 1, 374761393) ^ Math.imul(row + 1, 668265263) ^ Math.imul(w, 2246822519) ^ Math.imul(h, 3266489917)
  x = Math.imul(x ^ (x >>> 15), 2246822519)
  x = Math.imul(x ^ (x >>> 13), 3266489917)
  return (x ^ (x >>> 16)) >>> 0
}

function pickSize(rng: () => number, rectBias: number): Array<[number, number]> {
  const tries: Array<[number, number]> = []
  if (rng() < rectBias) {
    const u = rng()
    if (u < 0.12) tries.push([3, 1], [2, 1], [1, 3], [1, 2])
    else if (u < 0.24) tries.push([1, 3], [2, 1], [1, 2], [3, 1])
    else if (u < 0.62) tries.push([2, 1], [1, 2], [3, 1], [1, 3])
    else tries.push([1, 2], [2, 1], [1, 3], [3, 1])
  }
  tries.push([1, 1])
  return tries
}

/** 在 occ 标记的空位里按行主序随机铺满 1×1 / 1×2 / 2×1 / 1×3 / 3×1 矩形（不会覆盖 occ 或越界） */
function fillEmpty(occ: boolean[][], cols: number, rows: number, rng: () => number, rectBias: number, out: Slot[]) {
  const can = (c: number, r: number, w: number, h: number) => {
    if (c + w > cols || r + h > rows) return false
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (occ[y][x]) return false
    return true
  }
  const mark = (c: number, r: number, w: number, h: number) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) occ[y][x] = true
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (occ[r][c]) continue
      let size: [number, number] = [1, 1]
      for (const s of pickSize(rng, rectBias)) {
        if (can(c, r, s[0], s[1])) {
          size = s
          break
        }
      }
      mark(c, r, size[0], size[1])
      out.push({ col: c, row: r, w: size[0], h: size[1] })
    }
  }
}

/**
 * 生成整幅拼贴海报的拼贴块：
 * - 先按种子铺满整幅巨型海报（固定不动，像一张印好的大拼贴画）；
 * - 再把当前播放的 2×2 大封面「挖」进海报的 (hero.c, hero.r) 位置：只重新拼接被它压住的局部区域，
 *   其余位置的封面保持原样。点击某张封面后，这张海报只是整体平移，把新的 2×2 封面移到屏幕正中。
 */
export function buildPosterSlots(pg: PosterGrid, hero: Cell, seed: number): { hero: Cell; slots: Slot[] } {
  const hc = Math.min(pg.maxC, Math.max(pg.minC, hero.c))
  const hr = Math.min(pg.maxR, Math.max(pg.minR, hero.r))
  const { cols, rows } = pg
  const occ: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false))
  const mark = (c: number, r: number, w: number, h: number) => {
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) occ[y][x] = true
  }

  // 1) 基础整幅海报（不依赖 hero，保证同一种子下其余拼贴位置稳定）
  const base: Slot[] = []
  fillEmpty(occ, cols, rows, mulberry32(seed || 1), 0.66, base)

  // 2) 挖出 2×2 区域：保留不与它相交的拼贴块，被移除的拼贴块释放出的格子留待局部重铺
  const refillOcc: boolean[][] = Array.from({ length: rows }, () => new Array<boolean>(cols).fill(false))
  const stays: Slot[] = []
  for (const t of base) {
    const hit = !(t.col + t.w <= hc || t.col >= hc + 2 || t.row + t.h <= hr || t.row >= hr + 2)
    if (hit) continue
    stays.push(t)
    for (let y = t.row; y < t.row + t.h; y++) for (let x = t.col; x < t.col + t.w; x++) refillOcc[y][x] = true
  }

  // 3) 标记 2×2 大封面的位置，只重新拼接挖开的局部空洞
  mark(hc, hr, 2, 2)
  for (let y = hr; y < hr + 2; y++) for (let x = hc; x < hc + 2; x++) refillOcc[y][x] = true
  const refillSeed = (Math.imul(seed || 1, 2654435761) ^ Math.imul(hc + 1, 73856093) ^ Math.imul(hr + 1, 19349663)) >>> 0
  const refill: Slot[] = []
  fillEmpty(refillOcc, cols, rows, mulberry32(refillSeed), 0.72, refill)

  return { hero: { c: hc, r: hr }, slots: [...stays, ...refill] }
}
