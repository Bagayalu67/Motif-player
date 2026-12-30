import OpenCC from 'opencc-js';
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

// 转换器按需创建（不选繁体就完全不加载字典、不占启动时间），创建后复用
const converters: Partial<Record<HanziScript, Converter>> = {};

function getConverter(script: HanziScript): Converter | null {
  if (script === 'sc') return null;
  let converter = converters[script];
  if (!converter) {
    // OpenCC 官方只有台湾（tw）、香港（hk）两套地区字库；澳门与香港同属港澳字形标准，共用 hk
    const to = script === 'tw' ? 'tw' : 'hk';
    converter = OpenCC.Converter({ from: 'cn', to });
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
