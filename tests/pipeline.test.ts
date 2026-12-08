import assert from 'node:assert/strict';
import {copyFile, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {checkReferences, loadAssets} from '../src/assets/index.js';
import {measureCaptions} from '../src/render/captions.js';
import {prepareEpisode} from '../src/export/prepare.js';
import {loadJson, scriptSchema} from '../src/script/schema.js';
import {analyzeWav, compileTimeline, wavHeader} from '../src/timeline/index.js';

const assetFile = 'assets/manifest.json';
const episode = 'examples/episode-01.json';
const source = JSON.parse(await readFile(episode, 'utf8'));
const {manifest} = await loadAssets(assetFile);

test('validates both examples, including UTF-8 BOM', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'animation-'));
  try {
    const withBom = join(dir, '劇本 测试.json');
    await writeFile(withBom, '\ufeff' + JSON.stringify(source));
    for (const path of [withBom, 'examples/episode-02.json']) {
      const script = await loadJson(path, scriptSchema);
      checkReferences(script, manifest, path);
      assert.ok(measureCaptions(script, path).size > 0);
    }
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('locates invalid references, enums, strict fields and subtitle overflow', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'animation-'));
  const file = join(dir, 'bad.json');
  try {
    for (const [mutate, pointer] of [
      [(s: typeof source) => { s.scenes[0].cast.left = 'nobody'; }, /\/scenes\/0\/cast\/left/],
      [(s: typeof source) => { s.scenes[0].background = 'outside'; }, /\/scenes\/0\/background/],
      [(s: typeof source) => { s.scenes[0].beats[0].action = 'jump'; }, /\/scenes\/0\/beats\/0\/action/],
      [(s: typeof source) => { s.scenes[0].beats[0].emotion = 'angry'; }, /\/scenes\/0\/beats\/0\/emotion/],
      [(s: typeof source) => { s.scenes[0].beats[0]['bad/key'] = true; }, /\/scenes\/0\/beats\/0\/bad~1key/],
      [(s: typeof source) => { s.scenes[0].beats[0].zh = '请'.repeat(100); }, /\/scenes\/0\/beats\/0\/zh/],
    ] as const) {
      const invalid = structuredClone(source);
      mutate(invalid);
      await writeFile(file, JSON.stringify(invalid));
      await assert.rejects(async () => {
        const script = await loadJson(file, scriptSchema);
        checkReferences(script, manifest, file);
        measureCaptions(script, file);
      }, pointer);
    }
    const input = structuredClone(source);
    input.scenes[0].beats[0].ja = 'ありがとうございました。'.repeat(4);
    const script = scriptSchema.parse(input);
    assert.equal(measureCaptions(script, file).get('0:0')?.jaLines.length, 2);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

function wav(...samples: [count: number, level: number][]) {
  const chunks = samples.map(([count, level]) => {
    const pcm = Buffer.alloc(count * 2);
    for (let i = 0; i < count; i++) pcm.writeInt16LE(level, i * 2);
    return pcm;
  });
  const pcm = Buffer.concat(chunks);
  return Buffer.concat([wavHeader(pcm.length), pcm]);
}

test('fixed WAVs compile in absolute frames, preserve the tail and reorder after edits', () => {
  const cast = {left: 'mika', right: 'ren'};
  const scene = {background: 'convenience_store', cast};
  const line = {type: 'dialogue', speaker: 'left', ja: 'はい', zh: '好'};
  const script = scriptSchema.parse({schemaVersion: 1, title: 'test', scenes: [
    {...scene, id: 'one', beats: [{...line, shot: 'reaction_closeup', emotion: 'happy'},
      {type: 'insert', prop: 'shopping_bag', durationMs: 34}, {type: 'pause', durationMs: 1}]},
    {...scene, id: 'two', beats: [{type: 'pause', durationMs: 1}, {...line, emotion: 'surprised', expression: 'smile'}, line]},
  ]});
  const first = analyzeWav(wav([1600, 0], [1600, 3500], [1600, 18000], [13, 0]));
  assert.equal(first.sampleCount, 4813);
  assert.deepEqual(first.mouthFrames, ['closed', 'small', 'open', 'closed']);
  assert.throws(() => analyzeWav(wav([8, 0]).subarray(0, -1)), /truncated/);
  const silent = analyzeWav(wav([1601, 0]));
  assert.deepEqual(silent.mouthFrames, ['closed', 'closed']);
  const clips = new Map([['0:0', {...first, audioPath: 'first.wav'}],
    ['1:1', {...silent, audioPath: 'second.wav'}], ['1:2', {...silent, audioPath: 'third.wav'}]]);
  const captions = measureCaptions(script, 'test.json');
  const timeline = compileTimeline(script, clips, captions);
  assert.deepEqual(timeline.scenes.flatMap(s => s.events.map(e => [e.startFrame, e.endFrame, 'shot' in e ? e.shot : e.effect])), [
    [0, 4, 'reaction_closeup'], [4, 6, 'prop_closeup'], [6, 7, 'reaction_closeup'],
    [7, 8, 'counter_two_shot'], [8, 10, 'counter_two_shot'], [10, 12, 'counter_two_shot'],
  ]);
  const dialogue = timeline.scenes.flatMap(s => s.events).filter(e => e.type === 'dialogue');
  assert.deepEqual(dialogue.map(e => [e.emotion, e.expression, e.action]), [
    ['happy', 'smile', 'idle'], ['surprised', 'smile', 'idle'], ['neutral', 'neutral', 'idle'],
  ]);
  clips.set('0:0', {...analyzeWav(wav([9601, 10000])), audioPath: 'longer.wav'});
  const edited = compileTimeline(script, clips, captions);
  assert.equal(edited.scenes[0].events[0].endFrame, 7);
  assert.equal(edited.scenes[1].startFrame, 10);
  assert.equal(edited.totalFrames, 15);
});

test('V1.2 effects use distinct windows without consuming speech and overrides stay scene-local', async () => {
  const file = 'examples/family-gift.json';
  const {script, captions, voiceKeys} = await prepareEpisode(file, assetFile);
  const clips = new Map([...captions.keys()].map(key =>
    [key, {...analyzeWav(wav([17123, 12000])), audioPath: 'fixed.wav'}]));
  const timeline = compileTimeline(script, clips, captions, voiceKeys);
  let frame = 0;
  const effects: string[] = [];
  for (const scene of timeline.scenes) {
    assert.equal(scene.startFrame, frame);
    for (const [index, event] of scene.events.entries()) {
      assert.equal(event.startFrame, frame);
      frame = event.endFrame;
      if (event.type === 'dialogue') {
        assert.equal(frame - event.startFrame, 11);
        assert.equal(event.mouthFrames.length, 11);
        assert.equal(event.voiceKey, event.speaker === 'left' ? 'mika' : scene.id === 'practice' ? 'kotaro' : 'ren');
        if (event.teaching) {
          effects.push(event.teaching.effect);
          assert.equal(event.teaching.startFrame, event.startFrame);
          assert.equal(event.teaching.endFrame, frame);
        }
      } else if (event.type === 'teaching') {
        effects.push(event.effect);
        const previous = scene.events[index - 1];
        assert.equal(previous.type, 'dialogue');
        assert.equal(event.beatIndex, previous.beatIndex);
        assert.equal(frame - event.startFrame, Math.ceil(event.durationMs * 30 / 1000));
      }
    }
    assert.equal(scene.endFrame, frame);
  }
  assert.deepEqual(effects, ['prop_closeup', 'action_demo', 'action_demo', 'size_compare', 'card']);
});

test('V1.2 reports mismatched location, unsupported framing, unknown preset, prop and wide word cards', async () => {
  const family = JSON.parse(await readFile('examples/family-gift.json', 'utf8'));
  const dir = await mkdtemp(join(tmpdir(), 'animation-v12-'));
  const file = join(dir, 'bad.json');
  try {
    for (const [path, change] of [
      [/\/scenes\/0\/locationTag/, () => { family.scenes[0].locationTag = 'outdoors'; }],
      [/\/scenes\/0\/voiceOverrides\/left/, () => { family.scenes[0].voiceOverrides = {left: 'unknown'}; }],
      [/\/scenes\/0\/beats\/2\/teaching\/prop/, () => { family.scenes[0].beats[2].teaching.prop = 'missing'; }],
      [/\/scenes\/0\/beats\/2\/teaching\/term/, () => { family.scenes[0].beats[2].teaching.term = '写'.repeat(80); }],
    ] as const) {
      const backup = structuredClone(family.scenes);
      change();
      await writeFile(file, JSON.stringify(family));
      await assert.rejects(prepareEpisode(file, assetFile), path);
      family.scenes = backup;
    }
    const script = scriptSchema.parse(family);
    const restricted = structuredClone(manifest);
    restricted.backgrounds.reception_room.supportedShots = ['counter_two_shot'];
    assert.throws(() => checkReferences(script, restricted, file), /\/scenes\/0\/beats\/5\/shot/);
    await Promise.all(['store.png', 'family-photo.png'].map(name => copyFile(`assets/${name}`, join(dir, name))));
    const assetTest = join(dir, 'manifest.json');
    await writeFile(assetTest, JSON.stringify({characters: {}, props: {}, backgrounds: {
      legacy: {base: 'store.png'},
      mismatched: {base: 'store.png', foreground: 'family-photo.png'},
    }}));
    await assert.rejects(loadAssets(assetTest), /\/backgrounds\/mismatched\/foreground.*same aspect ratio/);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('a single PNG can be cast alongside a default character using the same script fields', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'animation-portrait-'));
  try {
    const assetFile = join(dir, 'manifest.json');
    const file = join(dir, 'script.json');
    const actor = manifest.characters.aoi;
    assert.ok('body' in actor);
    const paths = [actor.body, ...Object.values(actor.expressions).filter((path): path is string => path !== undefined),
      ...Object.values(actor.mouths), ...(actor.blink ? [actor.blink] : []), 'reception.png'];
    await Promise.all(paths.map(name => copyFile(`assets/${name}`, join(dir, name))));
    await copyFile('assets/family-photo.png', join(dir, '我的 图片.png'));
    const catalogue = {
      characters: {custom: {voiceKey: 'ren', image: '我的 图片.png'}, aoi: actor},
      backgrounds: {reception_room: {base: 'reception.png'}}, props: {},
    };
    const sample = {
      schemaVersion: 1, title: 'Portrait', scenes: [{
        id: 'portrait', background: 'reception_room', cast: {left: 'custom', right: 'aoi'},
        beats: [{type: 'dialogue', speaker: 'left', ja: 'こんにちは。', zh: '你好。', expression: 'smile',
          action: 'nod', shot: 'reaction_closeup'}],
      }],
    };
    await writeFile(file, JSON.stringify(sample));
    await writeFile(assetFile, JSON.stringify(catalogue));
    const prepared = await prepareEpisode(file, assetFile);
    assert.equal(prepared.voiceKeys.get('0:0'), 'ren');
    assert.ok(prepared.assets.sources.has('我的 图片.png'));
    catalogue.characters.custom.image = '../outside.png';
    await writeFile(assetFile, JSON.stringify(catalogue));
    await assert.rejects(prepareEpisode(file, assetFile), /\/characters\/custom\/image.*Path leaves asset root/);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});
