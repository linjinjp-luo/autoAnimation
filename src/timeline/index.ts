import {resolveExpression, type Dialogue, type Expression, type Mouth, type Script, type Side, type Teaching} from '../script/schema.js';
import type {BeatCaption, Caption, TeachingCaption} from '../render/captions.js';

import {FPS, WIDTH, HEIGHT, SAMPLE_RATE, SAMPLES_PER_FRAME} from './format.js';
export {FPS, WIDTH, HEIGHT, SAMPLE_RATE, SAMPLES_PER_FRAME} from './format.js';

export type MeasuredAudio = {audioPath: string; sampleCount: number; mouthFrames: Mouth[]};
type Interval = {startFrame: number; endFrame: number};
type EventBase = Interval & {beatIndex: number};
type DialogueShot = {shot: Dialogue['shot']; focus?: Side};
export type DialogueEvent = EventBase & DialogueShot & MeasuredAudio & {
  type: 'dialogue'; speaker: Side; emotion: NonNullable<Dialogue['emotion']>;
  expression: Expression; action: Dialogue['action']; subtitles: Caption; teaching?: TeachingEvent; voiceKey?: string;
};
export type TeachingEvent = EventBase & Teaching & {type: 'teaching'; speaker: Side; words: TeachingCaption};
export type Event = DialogueEvent | (EventBase & DialogueShot & {type: 'pause'}) |
  (EventBase & {type: 'insert'; shot: 'prop_closeup'; prop: string}) | TeachingEvent;
export type Timeline = {
  schemaVersion: 1; fps: number; width: number; height: number; totalFrames: number;
  scenes: (Interval & {id: string; background: string; cast: Record<Side, string>; events: Event[]})[];
};

export function analyzeWav(bytes: Buffer) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw new Error('Invalid or truncated RIFF/WAVE container');
  }
  let pcm: Buffer | undefined;
  let format = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const position = offset + 8;
    if (position + length + (length & 1) > bytes.length) throw new Error('Truncated WAV chunk');
    if (name === 'fmt ') {
      format = length >= 16 && bytes.readUInt16LE(position) === 1 && bytes.readUInt16LE(position + 2) === 1 &&
        bytes.readUInt32LE(position + 4) === SAMPLE_RATE && bytes.readUInt32LE(position + 8) === SAMPLE_RATE * 2 &&
        bytes.readUInt16LE(position + 12) === 2 && bytes.readUInt16LE(position + 14) === 16;
    }
    if (name === 'data') pcm = bytes.subarray(position, position + length);
    offset = position + length + (length & 1);
  }
  if (!format || !pcm?.length || pcm.length % 2) throw new Error('Expected nonempty 48 kHz mono 16-bit PCM WAV');
  const sampleCount = pcm.length / 2;
  const rms: number[] = [];
  let peak = 0;
  for (let start = 0; start < sampleCount; start += SAMPLES_PER_FRAME) {
    let squared = 0;
    for (let i = start; i < Math.min(start + SAMPLES_PER_FRAME, sampleCount); i++) {
      squared += pcm.readInt16LE(i * 2) ** 2;
    }
    const level = Math.sqrt(squared / SAMPLES_PER_FRAME) / 32768;
    rms.push(level);
    peak = Math.max(peak, level);
  }
  const mouthFrames: Mouth[] = rms.map(level =>
    level < Math.max(0.008, peak * .15) ? 'closed' : level < peak * .45 ? 'small' : 'open');
  return {pcm, sampleCount, mouthFrames, peakRms: peak};
}

export function wavHeader(pcmBytes: number) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBytes, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBytes, 40);
  return header;
}

export function compileTimeline(
  script: Script, clips: Map<string, MeasuredAudio>, captions: Map<string, BeatCaption>,
  voiceKeys?: ReadonlyMap<string, string>,
): Timeline {
  let frame = 0;
  const scenes: Timeline['scenes'] = script.scenes.map(({id, background, cast, beats}, sceneIndex) => {
    const startFrame = frame;
    let previousShot: DialogueShot = {shot: 'counter_two_shot'};
    const events: Event[] = beats.flatMap((beat, beatIndex): Event[] => {
      const startFrame = frame;
      if (beat.type === 'dialogue') {
        const key = `${sceneIndex}:${beatIndex}`;
        const clip = clips.get(key);
        const caption = captions.get(key);
        if (!clip || !caption) throw new Error(`Missing measured dialogue for ${id} beat ${beatIndex}`);
        const {teaching: words, ...subtitles} = caption;
        const duration = Math.ceil(clip.sampleCount / SAMPLES_PER_FRAME);
        if (!duration || clip.mouthFrames.length !== duration) throw new Error(`Invalid mouth frames for ${id} beat ${beatIndex}`);
        frame += duration;
        previousShot = {shot: beat.shot, ...(beat.shot === 'reaction_closeup' ? {focus: beat.speaker} : {})};
        const voiceKey = voiceKeys?.get(key);
        const dialogue: DialogueEvent = {type: beat.type, beatIndex, startFrame, endFrame: frame, ...previousShot, ...clip, subtitles,
          speaker: beat.speaker, action: beat.action, expression: resolveExpression(beat), emotion: beat.emotion ?? 'neutral',
          ...(voiceKey === undefined ? {} : {voiceKey})};
        if (!beat.teaching) return [dialogue];
        if (!words) throw new Error(`Missing teaching layout for ${id} beat ${beatIndex}`);
        const teachingFrames = Math.ceil(beat.teaching.durationMs * FPS / 1000);
        const teaching: TeachingEvent = {
          ...beat.teaching, beatIndex, type: 'teaching', speaker: beat.speaker, words,
          startFrame: beat.teaching.trigger === 'line_start' ? startFrame : frame,
          endFrame: beat.teaching.trigger === 'line_start' ? Math.min(startFrame + teachingFrames, frame) : frame + teachingFrames,
        };
        if (teaching.trigger === 'line_start') return [{...dialogue, teaching}];
        frame = teaching.endFrame;
        return [dialogue, teaching];
      }
      frame += Math.ceil(beat.durationMs * FPS / 1000);
      if (beat.type === 'insert') return [{type: beat.type, beatIndex, startFrame, endFrame: frame, shot: 'prop_closeup', prop: beat.prop}];
      return [{type: beat.type, beatIndex, startFrame, endFrame: frame, ...previousShot}];
    });
    return {id, background, cast, startFrame, endFrame: frame, events};
  });
  return {schemaVersion: 1, fps: FPS, width: WIDTH, height: HEIGHT, totalFrames: frame, scenes};
}
