import {SAMPLE_RATE} from '../timeline/format.js';
import {ffmpeg, run} from './process.js';

// Duplicate mono speech equally to both channels for ordinary stereo playback.
// Bound the filter output to the timeline, including encoder/resampler latency.
export function masteringFilter(samples: number, hasSpeech: boolean) {
  return [
    'pan=stereo|c0=c0|c1=c0',
    ...(hasSpeech ? ['loudnorm=I=-16:TP=-1.5:LRA=7'] : []),
    `aresample=${SAMPLE_RATE}`,
    `apad=whole_len=${samples}`,
    `atrim=end_sample=${samples}`,
    'asetpts=N/SR/TB',
  ].join(',');
}

export async function checkAudibility(video: string) {
  const report = await run(ffmpeg(), ['-hide_banner', '-nostdin', '-nostats', '-i', video,
    '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-'], 'stderr');
  const match = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/u.exec(report);
  if (!match || Number(match[1]) < -42) throw new Error('Decoded AAC stream contains no audible dialogue');
}
