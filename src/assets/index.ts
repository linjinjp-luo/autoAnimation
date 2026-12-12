import {lstat, realpath, stat, readFile} from 'node:fs/promises';
import {dirname, isAbsolute, relative, resolve, sep} from 'node:path';
import {loadImage} from '@napi-rs/canvas';
import {z} from 'zod';
import {expressions, Invalid, isModern, loadJson, mouths, poses, resolveExpression, sceneCast, shots, text, type Pose, type Script} from '../script/schema.js';
import {checkPerformance} from '../script/performance.js';

const image = text.refine(value => /\.png$/i.test(value), 'Expected PNG path');
const size = z.number().int().positive().max(4096);
const poseLayers = z.object({body: z.array(image).min(1).max(4), front: image.optional()}).strict();
const layeredCharacter = z.object({
  voiceKey: text, width: size, height: size, body: image,
  headPivot: z.object({x: z.number().nonnegative(), y: z.number().nonnegative()}).strict(),
  expressions: z.object({neutral: image, smile: image.optional(), surprised: image.optional()}).strict(),
  mouths: z.object({closed: image, small: image, open: image}).strict(),
  blink: image.optional(),
  gesture: z.object({sleeve: z.string().regex(/^#[\da-f]{6}$/i), skin: z.string().regex(/^#[\da-f]{6}$/i)}).strict().optional(),
  // 姿势替换身体层；多张身体图按固定节奏交替（如挥手），front 是画在脸前的手，随头部一起动
  poses: z.object({wave: poseLayers.optional(), cheer: poseLayers.optional(), forehead: poseLayers.optional(),
    think: poseLayers.optional()} satisfies Record<Pose, unknown>).strict().optional(),
}).strict().refine(c => c.headPivot.x <= c.width && c.headPivot.y <= c.height, {
  path: ['headPivot'], message: 'Pivot must lie inside the character canvas',
});
const portraitCharacter = z.object({voiceKey: text, image}).strict();
const character = z.union([layeredCharacter, portraitCharacter]);
const manifestSchema = z.object({
  characters: z.record(character),
  backgrounds: z.record(z.object({
    base: image, foreground: image.optional(), locationTags: z.array(text).min(1).optional(),
    supportedShots: z.array(z.enum(shots)).min(1).optional(),
    maxCast: z.number().int().min(1).max(3).optional(),
  }).strict()),
  props: z.record(z.object({image}).strict()),
}).strict();
export type Manifest = z.infer<typeof manifestSchema>;

const strings = z.array(text).min(1);
const profilesSchema = z.object({
  schemaVersion: z.literal(1),
  characters: z.record(z.object({
    displayName: text, appearance: text, traits: strings,
    speech: z.object({register: z.enum(['polite', 'casual', 'mixed']), habits: strings, examplesJa: strings}).strict(),
  }).strict()),
}).strict();

export function lookup<T>(record: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function loadAssets(file: string) {
  const manifest = await loadJson(file, manifestSchema);
  const root = await realpath(dirname(resolve(file))).catch(error => {
    throw new Invalid(file, [], String(error));
  });
  const sources = new Map<string, string>();
  async function checkImage(name: string, path: string[], width?: number, height?: number) {
    try {
      if (isAbsolute(name) || /^[a-z]:/i.test(name)) throw new Error('Expected relative path');
      const lexical = relative(root, resolve(root, name));
      if (!lexical || isAbsolute(lexical) || lexical === '..' || lexical.startsWith('..' + sep)) {
        throw new Error('Path leaves asset root');
      }
      const absolute = await realpath(resolve(root, name));
      const inside = relative(root, absolute);
      if (isAbsolute(inside) || inside === '..' || inside.startsWith('..' + sep)) throw new Error('Path leaves asset root');
      if (!(await stat(absolute)).isFile()) throw new Error('Expected file');
      const png = await readFile(absolute);
      if (png.length < 33 || !png.subarray(0, 8).equals(pngSignature) || png.toString('ascii', 12, 16) !== 'IHDR') {
        throw new Error('Invalid PNG header');
      }
      const imageWidth = png.readUInt32BE(16);
      const imageHeight = png.readUInt32BE(20);
      if (width !== undefined && (imageWidth !== width || imageHeight !== height)) {
        throw new Error(`Expected ${width}×${height} PNG canvas`);
      }
      await loadImage(png);
      sources.set(name, absolute);
      return {width: imageWidth, height: imageHeight};
    } catch (error) {
      throw new Invalid(file, path, `${name}: ${String(error)}`);
    }
  }
  for (const [id, value] of Object.entries(manifest.characters)) {
    const path = ['characters', id];
    if ('image' in value) {
      await checkImage(value.image, [...path, 'image']);
      continue;
    }
    await checkImage(value.body, [...path, 'body'], value.width, value.height);
    for (const key of expressions) {
      const layer = value.expressions[key];
      if (layer) await checkImage(layer, [...path, 'expressions', key], value.width, value.height);
    }
    for (const key of mouths) await checkImage(value.mouths[key], [...path, 'mouths', key], value.width, value.height);
    if (value.blink) await checkImage(value.blink, [...path, 'blink'], value.width, value.height);
    for (const pose of poses) {
      const layers = value.poses?.[pose];
      if (!layers) continue;
      for (const [i, layer] of layers.body.entries()) await checkImage(layer, [...path, 'poses', pose, 'body', String(i)], value.width, value.height);
      if (layers.front) await checkImage(layers.front, [...path, 'poses', pose, 'front'], value.width, value.height);
    }
  }
  for (const [id, value] of Object.entries(manifest.backgrounds)) {
    const base = await checkImage(value.base, ['backgrounds', id, 'base']);
    if (value.foreground) {
      const path = ['backgrounds', id, 'foreground'];
      const overlay = await checkImage(value.foreground, path);
      if (overlay.width * base.height !== overlay.height * base.width) {
        throw new Invalid(file, path, 'Foreground and background must have the same aspect ratio');
      }
    }
  }
  for (const [id, value] of Object.entries(manifest.props)) await checkImage(value.image, ['props', id, 'image']);

  const profileFile = resolve(root, 'character_profiles.json');
  const present = await lstat(profileFile).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw new Invalid(profileFile, [], String(error));
  });
  const profiles = present ? await loadJson(profileFile, profilesSchema) : undefined;
  if (profiles) {
    for (const id of Object.keys(profiles.characters)) {
      if (!lookup(manifest.characters, id)) throw new Invalid(profileFile, ['characters', id], 'Unknown character ID');
    }
  }
  return {manifest, sources, profiles: profiles?.characters};
}

export function checkReferences(script: Script, manifest: Manifest, file: string) {
  script.scenes.forEach((scene, sceneIndex) => {
    const path = ['scenes', sceneIndex];
    const background = lookup(manifest.backgrounds, scene.background);
    if (!background) throw new Invalid(file, [...path, 'background'], `Unknown background ${scene.background}`);
    if (scene.locationTag !== undefined && !background.locationTags?.includes(scene.locationTag)) {
      throw new Invalid(file, [...path, 'locationTag'], `Location ${scene.locationTag} is not declared by ${scene.background}`);
    }
    const modern = isModern(scene);
    const cast = sceneCast(scene);
    const actors = new Map(cast.map(member => [member.id, member]));
    if (modern && cast.length > (background.maxCast ?? 2)) throw new Invalid(file, [...path, 'cast'], `Background ${scene.background} supports at most ${background.maxCast ?? 2} actors`);
    cast.forEach((member, index) => {
      if (!lookup(manifest.characters, member.assetId)) throw new Invalid(file,
        [...path, 'cast', ...(modern ? [index, 'assetId'] : [member.id])], `Unknown character ${member.assetId}`);
    });
    let previousShot: typeof shots[number] = 'counter_two_shot';
    scene.beats.forEach((beat, index) => {
      const beatPath = [...path, 'beats', index];
      if (beat.type === 'dialogue') previousShot = beat.shot;
      const shot = beat.type === 'insert' ? 'prop_closeup' : modern && beat.type === 'pause' ? 'counter_two_shot' : previousShot;
      if (background.supportedShots && !background.supportedShots.includes(shot)) {
        throw new Invalid(file, beat.type === 'dialogue' ? [...beatPath, 'shot'] : beatPath, `Background ${scene.background} does not support ${shot}`);
      }
      if (beat.type === 'insert' && !lookup(manifest.props, beat.prop)) {
        throw new Invalid(file, [...beatPath, 'prop'], `Unknown prop ${beat.prop}`);
      }
      if (beat.type === 'dialogue') {
        const member = actors.get(beat.speaker);
        if (!member) throw new Invalid(file, [...beatPath, 'speaker'], `Unknown actor ${beat.speaker}`);
        const character = manifest.characters[member.assetId];
        if ('expressions' in character && !character.expressions[resolveExpression(beat)]) {
          const key = beat.expression || !beat.emotion ? 'expression' : 'emotion';
          throw new Invalid(file, [...beatPath, key], `Character lacks expression ${resolveExpression(beat)}`);
        }
      }
      if (beat.type === 'dialogue' && beat.teaching?.prop && !lookup(manifest.props, beat.teaching.prop)) {
        throw new Invalid(file, [...beatPath, 'teaching', 'prop'], `Unknown prop ${beat.teaching.prop}`);
      }
    });
    if (modern) checkPerformance(scene, manifest, file, path);
  });
}
