/**
 * 歌词断句换行算法（纯函数，无 React 依赖）：
 * 把一句过长的歌词按「断句处」拆成多行，而不是让 CSS 顶到列边缘才硬折。
 * 候选断点：标点/空格之后（最优先）→ 中文分词边界（次优先，避开虚词）→ 逐字兜底。
 * 行数取能放下整句的最少行数，再在同样行数下选一组最均衡、且尽量落在强断点上的切分。
 */

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/** 不喜欢出现在行首的虚词（应跟在前一个字后面） */
const NO_LINE_START = new Set(Array.from('的地得了着过吗呢吧啊呀哦嘛么把被对给让向从跟与和及或'));
/** 不喜欢落在行尾的虚词 / 副词（需要引出后面的内容；副词应和后面的动词连在一起） */
const NO_LINE_END = new Set(Array.from('而却把被对给让向从跟与和及或是在不没别太很最更都也就才又还再总只正刚已曾将'));
const LYRIC_PUNCT = new Set(Array.from('，。、！？；：,.!?;:…～~—'));
const LYRIC_OPENERS = new Set(Array.from('（(「『《〈【“‘[{'));
const LYRIC_CLOSERS = new Set(Array.from('，。、！？；：,.!?;:…）)」』》〉】”’]}'));
/** 主谓/分句起头的高优先断句点 */
const CLAUSE_START_CHARS = new Set(Array.from('你我他她它您咱这那谁们都不没别就才却而但可只'));
const CLAUSE_START_WORDS = [
  '因为', '所以', '如果', '假如', '要是', '虽然', '但是', '可是', '不过', '然后', '于是',
  '只是', '就是', '都是', '也是', '还是', '不是', '没有', '不会', '不能', '不要', '不再',
  '已经', '终于', '依然', '仍然', '总是', '一直', '曾经', '也许', '或许', '可能', '应该',
  '必须', '一定', '真的', '其实', '原来', '本来', '当然', '难道', '只要', '只有', '无论',
  '不管', '即使', '哪怕', '直到', '每当', '突然', '忽然', '结果', '最后', '后来',
  '为什么', '怎么', '什么', '何时', '多少',
  '我们', '你们', '他们', '她们', '它们', '咱们', '大家', '自己',
];

export interface WrapResult {
  rows: string[];
  widths: number[];
}

export function wrapLyricText(
  chars: string[],
  natural: number,
  limit: number,
  measure: (text: string) => number,
): WrapResult {
  const text = chars.join('');
  const n = chars.length;
  if (n < 2 || natural <= limit + 0.5) return { rows: [text], widths: [natural] };
  const kinds = new Map<number, number>(); // 断点位置（新行起始字的下标）→ 类型 0 标点 / 1 词边界 / 2 逐字兜底
  const addPhrase = (pos: number, kind: number) => {
    if (pos <= 0 || pos >= n) return;
    const prev = chars[pos - 1];
    const next = chars[pos];
    if (LYRIC_OPENERS.has(prev) || LYRIC_CLOSERS.has(next)) return;
    if (NO_LINE_START.has(next) || NO_LINE_END.has(prev)) return;
    // 判断动词“是”必须和后面的宾语连在一起（“不是 / 你想要的礼物”是错误断句，应断成“我的付出 / 不是你想要的礼物”）
    if (prev === '是') return;
    // 标点之后、或主谓/分句起头之前 → 视为最自然的断句点
    const rest = chars.slice(pos).join('');
    if (kind > 0 && (CLAUSE_START_CHARS.has(next) || CLAUSE_START_WORDS.some((w) => rest.startsWith(w)))) kind = 0;
    // 对仗 / 复沓结构：后半句以与句首相同的字开头，且断点前一字与句末相同
    // （如「用你指尖缠我 / 用热吻逃避我」），优先在此断开，避免把句末的“我”划到下一句行首
    if (kind > 0 && next === chars[0] && prev === chars[n - 1]) kind = 0;
    const cur = kinds.get(pos);
    if (cur === undefined || kind < cur) kinds.set(pos, kind);
  };
  for (let i = 0; i < n; i++) {
    if (LYRIC_PUNCT.has(chars[i]) || /\s/.test(chars[i])) addPhrase(i + 1, 0);
  }
  try {
    const seg = new Intl.Segmenter('zh-Hans', { granularity: 'word' });
    let acc = 0;
    for (const part of seg.segment(text)) {
      acc += Array.from(part.segment).length;
      addPhrase(acc, 1);
    }
  } catch {
    /* Intl.Segmenter 不可用时只用标点 + 逐字兜底 */
  }
  for (let i = 1; i < n; i++) {
    if (kinds.has(i)) continue;
    if (LYRIC_OPENERS.has(chars[i - 1]) || LYRIC_CLOSERS.has(chars[i])) continue;
    kinds.set(i, 2);
  }
  const cuts = [0, ...Array.from(kinds.keys()).sort((a, b) => a - b), n];
  const M = cuts.length;
  const prefix = new Array<number>(M);
  prefix[0] = 0;
  for (let i = 1; i < M; i++) prefix[i] = measure(chars.slice(0, cuts[i]).join(''));

  // 最少行数（贪心：每行在可行断点中尽量放满）
  let k = 1;
  let start = 0;
  for (let i = 1; i < M; i++) {
    if (prefix[i] - prefix[start] > limit + 0.5) {
      k++;
      start = i - 1;
    }
  }
  if (k > n) {
    const rows = Array.from(text);
    return { rows, widths: rows.map((r) => measure(r)) };
  }
  const target = natural / k;
  // 标点 / 分句起头：适度奖励在此断开（但不能盖过明显的长短失衡）；词边界轻微惩罚；逐字兜底重罚
  const R0 = -Math.pow(0.18 * limit, 2);
  const P1 = (0.22 * limit) ** 2;
  const P2 = (0.6 * limit) ** 2;
  const penalty = (kind: number) => (kind === 0 ? R0 : kind === 1 ? P1 : P2);
  const INF = Number.POSITIVE_INFINITY;
  let dp: number[] = new Array(M).fill(INF);
  dp[0] = 0;
  const parents: number[][] = [];
  for (let r = 1; r <= k; r++) {
    const ndp: number[] = new Array(M).fill(INF);
    const par: number[] = new Array(M).fill(-1);
    for (let b = 1; b < M; b++) {
      const rowPenalty = b < M - 1 ? penalty(kinds.get(cuts[b]) ?? 2) : 0;
      for (let a = 0; a < b; a++) {
        if (dp[a] === INF) continue;
        const w = prefix[b] - prefix[a];
        if (w > limit + 0.5) continue;
        const cost = dp[a] + (w - target) * (w - target) + rowPenalty;
        if (cost < ndp[b]) {
          ndp[b] = cost;
          par[b] = a;
        }
      }
    }
    dp = ndp;
    parents.push(par);
  }
  if (dp[M - 1] === INF) return { rows: [text], widths: [natural] };
  const rowsRev: string[] = [];
  let b = M - 1;
  for (let r = k; r >= 1; r--) {
    const a = parents[r - 1][b];
    if (a < 0) break;
    rowsRev.push(chars.slice(cuts[a], cuts[b]).join(''));
    b = a;
  }
  const rows = rowsRev.reverse();
  return { rows, widths: rows.map((row) => measure(row)) };
}
