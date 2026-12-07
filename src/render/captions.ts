import {createCanvas, GlobalFonts} from '@napi-rs/canvas';
import {fileURLToPath} from 'node:url';
import {Invalid, type Script} from '../script/schema.js';

const MAX_WIDTH = 1512;
const FONT = {ja: '50px LessonJP', zh: '39px LessonSC'} as const;
type Language = keyof typeof FONT;
export type Caption = {ja: string; zh: string; jaLines: string[]; zhLines: string[]};
export type TeachingCaption = {term: string[]; reading: string[]; zh: string[]};
export type BeatCaption = Caption & {teaching?: TeachingCaption};
const TEACHING_FONT = {term: '600 58px LessonJP', reading: '34px LessonJP', zh: '38px LessonSC'} as const;
const punctuation = /[。、！？；，：,.!?;:]/u;

function wrap(text: string, fits: (line: string) => boolean): string[] | undefined {
  const lines: string[] = [];
  const segmenter = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
  for (const paragraph of text.split(/\r\n|[\r\n]/u)) {
    let graphemes = [...segmenter.segment(paragraph.trim())].map(item => item.segment);
    if (!graphemes.length) lines.push('');
    while (graphemes.length && lines.length < 2) {
      const remainder = graphemes.join('');
      if (fits(remainder)) {
        lines.push(remainder);
        graphemes = [];
        break;
      }
      let limit = 0;
      let preferred = 0;
      for (let index = 1; index <= graphemes.length; index++) {
        if (!fits(graphemes.slice(0, index).join(''))) break;
        limit = index;
        if (punctuation.test(graphemes[index - 1]) && fits(graphemes.slice(index).join('').trimStart())) preferred = index;
      }
      if (!limit) return;
      const cut = preferred || limit;
      lines.push(graphemes.slice(0, cut).join('').trimEnd());
      graphemes = graphemes.slice(cut);
      while (graphemes.length && !graphemes[0].trim()) graphemes.shift();
    }
    if (graphemes.length || lines.length > 2) return;
  }
  return lines;
}

export function measureCaptions(script: Script, file: string): Map<string, BeatCaption> {
  for (const [code, alias] of [['JP', 'LessonJP'], ['SC', 'LessonSC']]) {
    const path = fileURLToPath(new URL(`../../../assets/fonts/NotoSans${code}.ttf`, import.meta.url));
    if (!GlobalFonts.has(alias) && !GlobalFonts.registerFromPath(path, alias)) {
      throw new Invalid(file, [], `Cannot load subtitle font ${path}`);
    }
  }
  const context = createCanvas(1, 1).getContext('2d');
  function layout(text: string, font: string, width: number, path: (string | number)[]) {
    context.font = font;
    const lines = wrap(text, line => {
      const metrics = context.measureText(line);
      return Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) <= width;
    });
    if (!lines) throw new Invalid(file, path, 'Text exceeds two visual lines. Shorten the text.');
    return lines;
  }
  const captions = new Map<string, BeatCaption>();
  script.scenes.forEach((scene, index) => scene.beats.forEach((beat, beatIndex) => {
    if (beat.type !== 'dialogue') return;
    const path = ['scenes', index, 'beats', beatIndex];
    const ja = beat.jaReading ?? beat.ja;
    const caption: BeatCaption = {
      ja, zh: beat.zh, jaLines: layout(ja, FONT.ja, MAX_WIDTH, [...path, beat.jaReading === undefined ? 'ja' : 'jaReading']),
      zhLines: layout(beat.zh, FONT.zh, MAX_WIDTH, [...path, 'zh']),
    };
    if (beat.teaching) {
      const {term, reading, zh} = beat.teaching;
      const wordPath = [...path, 'teaching'];
      caption.teaching = {
        term: layout(term, TEACHING_FONT.term, 524, [...wordPath, 'term']),
        reading: layout(reading, TEACHING_FONT.reading, 524, [...wordPath, 'reading']),
        zh: layout(zh, TEACHING_FONT.zh, 524, [...wordPath, 'zh']),
      };
    }
    captions.set(`${index}:${beatIndex}`, caption);
  }));
  return captions;
}

export function teachingImage(words: TeachingCaption) {
  const keys = ['term', 'reading', 'zh'] as const;
  const spacing = {term: 65, reading: 39, zh: 44};
  const height = keys.reduce((sum, key) => sum + words[key].length * spacing[key], 12);
  const canvas = createCanvas(560, height);
  const context = canvas.getContext('2d');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let y = 6;
  for (const key of keys) {
    context.font = TEACHING_FONT[key];
    context.fillStyle = key === 'term' ? '#183f39' : '#3e655c';
    for (const line of words[key]) {
      context.fillText(line, 280, y + spacing[key] / 2);
      y += spacing[key];
    }
  }
  return canvas.toBuffer('image/png');
}

export function captionImage(caption: Caption) {
  const width = 1624;
  const height = 36 + 63 * caption.jaLines.length + 51 * caption.zhLines.length;
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.beginPath();
  context.roundRect(0, 0, width, height, 24);
  context.fillStyle = '#152c2bf2';
  context.fill();
  context.beginPath();
  context.roundRect(24, 28, 5, height - 56, 3);
  context.fillStyle = '#e3b87a';
  context.fill();
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let y = 18;
  for (const language of ['ja', 'zh'] as const) {
    const lineHeight = language === 'ja' ? 63 : 51;
    context.font = FONT[language];
    context.fillStyle = language === 'ja' ? '#fff7e4' : '#f0cf96';
    for (const line of caption[`${language}Lines`]) {
      context.fillText(line, width / 2, y + lineHeight / 2);
      y += lineHeight;
    }
  }
  return canvas.toBuffer('image/png');
}
