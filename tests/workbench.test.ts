import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {prepareDraft} from '../src/export/prepare.js';
import {compileTimeline, SAMPLES_PER_FRAME, type MeasuredAudio} from '../src/timeline/index.js';
import {parseDialogue} from '../src/web/ai.js';

const manifest = 'assets/manifest.json';
test('AI input preserves named speakers, punctuation, order and dialogue whitespace', () => {
  assert.deepEqual(parseDialogue('小野： 家族の写真です。\r\n李:これ、どうぞ。  \n田中：きれい。'), [
    {id: 1, name: '小野', ja: '家族の写真です。'}, {id: 2, name: '李', ja: 'これ、どうぞ。  '},
    {id: 3, name: '田中', ja: 'きれい。'},
  ]);
  assert.throws(() => parseDialogue('発言者がありません。'), /第 1 行/);
});

test('three actors keep their identities after a swap and a longer line shifts the handoff', async () => {
  const source = JSON.parse(await readFile('examples/workbench-family.json', 'utf8'));
  const {script, voiceKeys, captions} = await prepareDraft(source, manifest);
  const clips = new Map<string, MeasuredAudio>();
  for (const key of captions.keys()) clips.set(key, {audioPath: `${key}.wav`, sampleCount: 90 * SAMPLES_PER_FRAME, mouthFrames: Array(90).fill('closed')});
  const start = compileTimeline(script, clips, captions, voiceKeys);
  assert.deepEqual(compileTimeline(script, clips, captions, voiceKeys), start);
  const handoff = start.scenes[0].propChanges!.find(cue => cue.type === 'handoff')!;
  assert.equal(handoff.frame, 408);
  assert.equal(handoff.to, 'ono');
  assert.deepEqual(handoff.transition, {startFrame: 388, endFrame: 423});
  source.scenes[0].cast.find((actor: {id: string}) => actor.id === 'ono').position = 'center';
  source.scenes[0].cast.find((actor: {id: string}) => actor.id === 'tanaka').position = 'right';
  const swapped = await prepareDraft(source, manifest);
  assert.deepEqual(swapped.voiceKeys, voiceKeys);
  const previous = clips.get('0:3')!;
  clips.set('0:3', {...previous, sampleCount: 110 * SAMPLES_PER_FRAME, mouthFrames: Array(110).fill('closed')});
  const longer = compileTimeline(swapped.script, clips, swapped.captions, swapped.voiceKeys);
  const shifted = longer.scenes[0].propChanges!.find(cue => cue.type === 'handoff')!;
  assert.equal(shifted.frame, handoff.frame + 20);
  assert.equal(shifted.to, 'ono');
  clips.set('0:4', {audioPath: 'short.wav', sampleCount: 2 * SAMPLES_PER_FRAME, mouthFrames: ['closed', 'closed']});
  assert.throws(() => compileTimeline(swapped.script, clips, captions, voiceKeys), /insufficient frames/);
  source.scenes[0].beats[4].performance.props[0].to = 'li';
  await assert.rejects(prepareDraft(source, manifest), /current holder must transfer to a different actor/);
});
