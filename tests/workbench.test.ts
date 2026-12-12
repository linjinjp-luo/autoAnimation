import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {prepareDraft} from '../src/export/prepare.js';
import {compileTimeline, SAMPLES_PER_FRAME, type DialogueEvent, type MeasuredAudio} from '../src/timeline/index.js';
import {parseDialogue, readDialogue} from '../src/web/ai.js';

const manifest = 'assets/manifest.json';
test('AI input preserves named speakers, punctuation, order and dialogue whitespace', () => {
  assert.deepEqual(parseDialogue('小野： 家族の写真です。\r\n李:これ、どうぞ。  \n田中：きれい。'), [
    {id: 1, name: '小野', ja: '家族の写真です。'}, {id: 2, name: '李', ja: 'これ、どうぞ。  '},
    {id: 3, name: '田中', ja: 'きれい。'},
  ]);
  assert.throws(() => parseDialogue('発言者がありません。'), /第 1 行/);
});

test('AI input accepts speaker names on their own line and skips the lesson heading', () => {
  const source = '第2課\n今日は早く帰らせていただけませんか。\n目標\n「風邪気味」\n今井：\nすみません、小林さん。\n' +
    '小林:\r\n　今井、どうした。\n\n今井：はい、気をつけます。\n小林：\nお大事に。';
  assert.deepEqual(readDialogue(source), {
    heading: ['第2課', '今日は早く帰らせていただけませんか。', '目標', '「風邪気味」'],
    lines: [
      {id: 6, name: '今井', ja: 'すみません、小林さん。'}, {id: 8, name: '小林', ja: '今井、どうした。'},
      {id: 10, name: '今井', ja: 'はい、気をつけます。'}, {id: 12, name: '小林', ja: 'お大事に。'},
    ],
  });
  assert.throws(() => parseDialogue('今井：\n小林：はい。'), /第 1 行「今井：」后缺少台词/);
  assert.throws(() => parseDialogue('今井：すみません。\n小林：\n'), /第 2 行「小林：」后缺少台词/);
  assert.throws(() => parseDialogue('今井：\nすみません。\n途中の見出し\n小林：はい。'), /第 3 行需要/);
  assert.throws(() => parseDialogue('第2課\n目標'), /第 1 行/);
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

test('poses, effects and stage entrances are validated and compiled to frames', async () => {
  const source = {schemaVersion: 2, title: '早退', scenes: [{id: 'office', background: 'office', autoMotion: 'on',
    cast: [{id: 'imai', displayName: '今井', assetId: 'mei', position: 'left'}, {id: 'boss', displayName: '小林', assetId: 'tanu', position: 'right'}],
    beats: [
      {type: 'dialogue', speaker: 'imai', ja: 'すみません。', zh: '不好意思。', performance: {
        actors: [{actor: 'imai', action: 'enter', start: 0, end: .5}, {actor: 'imai', pose: 'forehead', start: .2, end: 1}],
        effects: [{type: 'thought', actor: 'imai', prop: 'thermometer', start: .5, end: 1}]}},
      {type: 'dialogue', speaker: 'boss', ja: 'お大事に。', zh: '保重。', performance: {
        actors: [{actor: 'boss', pose: 'wave', start: 0, end: 1}, {actor: 'imai', action: 'exit', start: .5, end: 1}],
        effects: [{type: 'exclaim', actor: 'boss', start: 0, end: .4}]}},
    ]}]};
  const {script, captions, voiceKeys} = await prepareDraft(source, manifest);
  const clips = new Map<string, MeasuredAudio>();
  for (const key of captions.keys()) clips.set(key, {audioPath: `${key}.wav`, sampleCount: 60 * SAMPLES_PER_FRAME, mouthFrames: Array(60).fill('closed')});
  const timeline = compileTimeline(script, clips, captions, voiceKeys);
  const [first, second] = timeline.scenes[0].events as DialogueEvent[];
  assert.deepEqual(first.performance!.effects, [{type: 'thought', actor: 'imai', prop: 'thermometer', start: .5, end: 1, startFrame: 30, endFrame: 60}]);
  assert.equal(second.performance!.actors[1].startFrame, 90);

  const clone = () => JSON.parse(JSON.stringify(source));
  const reenter = clone();
  reenter.scenes[0].beats[1].performance.actors[1].action = 'enter';
  await assert.rejects(prepareDraft(reenter, manifest), /imai is already on stage/);
  const legacyActor = clone();
  legacyActor.scenes[0].cast[0].assetId = 'mika';
  await assert.rejects(prepareDraft(legacyActor, manifest), /lacks this pose/);
  const emptyBubble = clone();
  delete emptyBubble.scenes[0].beats[0].performance.effects[0].prop;
  await assert.rejects(prepareDraft(emptyBubble, manifest), /thought bubble needs a prop/);
});
