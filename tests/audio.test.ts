import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {checkAudibility, masteringFilter} from '../src/export/audio.js';
import {ffmpeg, ffprobe, run} from '../src/export/process.js';
import {SAMPLE_RATE, SAMPLES_PER_FRAME} from '../src/timeline/format.js';

test('mastering raises quiet speech, preserves AAC sample length, and rejects a silent stream', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'animation-aac-'));
  const input = join(dir, 'track.pcm');
  const output = join(dir, 'track.m4a');
  const samples = SAMPLES_PER_FRAME * 67;
  const pcm = Buffer.alloc(samples * 2);
  for (let sample = 0; sample < samples - 3200; sample++) {
    pcm.writeInt16LE(Math.round(1100 * Math.sin(2 * Math.PI * 220 * sample / SAMPLE_RATE)), sample * 2);
  }
  try {
    await writeFile(input, pcm);
    const encode = (hasSpeech: boolean) => run(ffmpeg(), ['-hide_banner', '-v', 'error', '-nostdin', '-y',
      '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', input,
      '-af', masteringFilter(samples, hasSpeech), '-c:a', 'aac', '-b:a', '192k', '-movie_timescale', String(SAMPLE_RATE), output]);
    await encode(true);
    const stream = JSON.parse(await run(ffprobe(), ['-v', 'error', '-select_streams', 'a:0', '-show_streams', '-of', 'json', output])).streams[0];
    assert.equal(stream.codec_name, 'aac');
    assert.equal(stream.channels, 2);
    assert.equal(stream.start_pts, 0);
    assert.equal(stream.duration_ts, samples);
    const report = await run(ffmpeg(), ['-hide_banner', '-nostats', '-i', output, '-af', 'volumedetect', '-f', 'null', '-'], 'stderr');
    const peak = Number(/max_volume:\s*(-?\d+(?:\.\d+)?)/u.exec(report)?.[1]);
    assert.ok(peak > -25, `Expected a level above the original -29.5 dBFS peak, got ${peak}`);
    await checkAudibility(output);
    await writeFile(input, Buffer.alloc(pcm.length));
    await encode(false);
    await assert.rejects(checkAudibility(output), /no audible dialogue/);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});
