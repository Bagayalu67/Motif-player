import { LyricLine } from '../types';

/** 歌词字体地区：简体 / 台湾正体 / 香港繁体 / 澳门繁体 */
export type HanziScript = 'sc' | 'tw' | 'hk' | 'mo';

export const HANZI_SCRIPT_OPTIONS: Array<{ value: HanziScript; label: string; hint: string }> = [
  { value: 'sc', label: '简体', hint: '保持歌词原文（简体中文）' },
  { value: 'tw', label: '台灣正體', hint: '转换为台湾正体字形与用字（如：裡、為、著）' },
  { value: 'hk', label: '香港繁體', hint: '转换为香港繁体字形与用字（如：裏、為、着）' },
  { value: 'mo', label: '澳門繁體', hint: '澳门与香港同用港澳字形标准，采用香港繁体字库转换' },
];

export const HANZI_SCRIPT_LABELS: Record<HanziScript, string> = {
  sc: '简体',
  tw: '台灣正體',
  hk: '香港繁體',
  mo: '澳門繁體',
};

type Converter = (text: string) => string;
type OpenCcModule = { Converter: (opts: { from: string; to: string }) => Converter };

// OpenCC 字典体积约 1 MB，默认不进主包：
// 只有用户真的选了非简体时才动态加载 cn2t 模块（加载后缓存，后续同步复用）。
let cn2t: OpenCcModule | null = null;
let loadPromise: Promise<void> | null = null;

/** 预加载 OpenCC 字典（可重复调用；sc 直接返回完成） */
export function ensureHanziLoaded(script: HanziScript): Promise<void> {
  if (script === 'sc' || cn2t) return Promise.resolve();
  if (!loadPromise) {
    loadPromise = import('opencc-js/cn2t')
      .then((m) => {
        const mod = (m && (m.default || m)) as unknown as OpenCcModule;
        if (mod && typeof mod.Converter === 'function') cn2t = mod;
      })
      .catch(() => {
        cn2t = null;
        loadPromise = null;
      });
  }
  return loadPromise;
}

export function isHanziLoaded(script: HanziScript): boolean {
  return script === 'sc' || Boolean(cn2t);
}

const converters: Partial<Record<HanziScript, Converter>> = {};

function getConverter(script: HanziScript): Converter | null {
  if (script === 'sc' || !cn2t) return null;
  let converter = converters[script];
  if (!converter) {
    // OpenCC 官方只有台湾（tw）、香港（hk）两套地区字库；澳门与香港同属港澳字形标准，共用 hk
    const to = script === 'tw' ? 'tw' : 'hk';
    converter = cn2t.Converter({ from: 'cn', to });
    converters[script] = converter;
  }
  return converter || null;
}

export function toHanziScript(text: string, script: HanziScript): string {
  const converter = getConverter(script);
  if (!converter || !text) return text;
  try {
    return converter(text);
  } catch (e) {
    return text;
  }
}

/**
 * 按所选字体地区转换整首歌词（正文、翻译与逐字时间轴里的字都一起转换，
 * 保证逐字时间轴与整行文本仍然对齐）。sc 或空列表直接返回原数组。
 * 字典尚未加载时先返回原文，加载完成后由 `ensureHanziLoaded` 的 Promise 触发重新计算。
 */
export function convertLyricLines(lines: LyricLine[], script: HanziScript): LyricLine[] {
  if (script === 'sc' || !lines.length) return lines;
  const converter = getConverter(script);
  if (!converter) return lines;
  try {
    return lines.map((line) => ({
      ...line,
      text: converter(line.text),
      translation: line.translation ? converter(line.translation) : line.translation,
      words: line.words ? line.words.map((w) => ({ ...w, text: converter(w.text) })) : line.words,
    }));
  } catch (e) {
    return lines;
  }
}
