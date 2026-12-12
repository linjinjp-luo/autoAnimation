import {bundle} from '@remotion/bundler';
import {renderMedia, selectComposition} from '@remotion/renderer';
import {copyFile, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, dirname, extname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Manifest, loadAssets} from '../assets/index.js';
import {captionImage, teachingImage} from '../render/captions.js';
import type {RenderProps} from '../render/index.js';
import {analyzeWav, compileTimeline, FPS, HEIGHT, SAMPLE_RATE, SAMPLES_PER_FRAME, WIDTH, type MeasuredAudio, type Timeline} from '../timeline/index.js';
import {setupVoice, voiceCacheDir, VoiceFailure, type Adapter} from '../voice/index.js';
import {checkAudibility, masteringFilter} from './audio.js';
import {prepareEpisode} from './prepare.js';
import {ffmpeg, ffprobe, run} from './process.js';

type Options = {
  file: string; assetFile: string; out: string; voice?: Adapter; config?: string;
  onProgress?: (stage: RenderStage, completed?: number, total?: number) => void;
};
export type RenderStage = 'validate' | 'voice' | 'timeline' | 'picture' | 'mux' | 'verify';
type Stream = {
  codec_type: string; codec_name: string; width?: number; height?: number; avg_frame_rate?: string;
  pix_fmt?: string; nb_frames?: string; sample_rate?: string; channels?: number;
  duration_ts?: number; time_base?: string;
};

async function probe(file: string, totalFrames: number) {
  const data = JSON.parse(await run(ffprobe(), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])) as {streams: Stream[]};
  const video = data.streams.find(stream => stream.codec_type === 'video');
  const audio = data.streams.find(stream => stream.codec_type === 'audio');
  if (!video || video.codec_name !== 'h264' || video.width !== WIDTH || video.height !== HEIGHT ||
      video.avg_frame_rate !== `${FPS}/1` || video.pix_fmt !== 'yuv420p' || Number(video.nb_frames) !== totalFrames ||
      !audio || audio.codec_name !== 'aac' || audio.sample_rate !== String(SAMPLE_RATE) || audio.channels !== 2 ||
      audio.time_base !== `1/${SAMPLE_RATE}` || audio.duration_ts !== totalFrames * SAMPLES_PER_FRAME) {
    throw new Error(`ffprobe stream check failed: ${JSON.stringify(data.streams)}`);
  }
  return data;
}

async function buildAudio(timeline: Timeline, root: string, target: string) {
  const handle = await open(target, 'wx');
  try {
    for (const scene of timeline.scenes) {
      for (const event of scene.events) {
        const samples = (event.endFrame - event.startFrame) * SAMPLES_PER_FRAME;
        let remaining = samples;
        if (event.type === 'dialogue') {
          const {pcm, sampleCount} = analyzeWav(await readFile(join(root, event.audioPath)));
          if (sampleCount !== event.sampleCount || sampleCount > samples) throw new Error(`Audio changed for ${scene.id} beat ${event.beatIndex}`);
          await handle.writeFile(pcm);
          remaining -= sampleCount;
        }
        if (remaining) await handle.writeFile(Buffer.alloc(remaining * 2));
      }
    }
  } finally {
    await handle.close();
  }
}

async function renderPicture(job: string, assets: Awaited<ReturnType<typeof loadAssets>>, timeline: Timeline, output: string,
  onProgress?: Options['onProgress']) {
  const publicDir = join(job, 'public');
  await mkdir(publicDir);
  const paths = new Map<string, string>();
  for (const [name, source] of assets.sources) {
    const target = `art-${paths.size}.png`;
    await copyFile(source, join(publicDir, target));
    paths.set(name, target);
  }
  const manifest = structuredClone(assets.manifest) as Manifest;
  for (const character of Object.values(manifest.characters)) {
    if ('image' in character) {
      character.image = paths.get(character.image)!;
      continue;
    }
    character.body = paths.get(character.body)!;
    if (character.blink) character.blink = paths.get(character.blink)!;
    for (const key of Object.keys(character.expressions) as (keyof typeof character.expressions)[]) {
      character.expressions[key] = paths.get(character.expressions[key]!)!;
    }
    for (const key of Object.keys(character.mouths) as (keyof typeof character.mouths)[]) character.mouths[key] = paths.get(character.mouths[key])!;
    for (const layers of Object.values(character.poses ?? {})) {
      if (!layers) continue;
      layers.body = layers.body.map(layer => paths.get(layer)!);
      if (layers.front) layers.front = paths.get(layers.front)!;
    }
  }
  for (const background of Object.values(manifest.backgrounds)) {
    background.base = paths.get(background.base)!;
    if (background.foreground) background.foreground = paths.get(background.foreground)!;
  }
  for (const prop of Object.values(manifest.props)) prop.image = paths.get(prop.image)!;
  const captions: RenderProps['captions'] = {};
  const teachingLabels: RenderProps['teachingLabels'] = {};
  for (const scene of timeline.scenes) {
    for (const event of scene.events) {
      if (event.type === 'dialogue') {
        const name = `subtitle-${event.startFrame}.png`;
        await writeFile(join(publicDir, name), captionImage(event.subtitles));
        captions[String(event.startFrame)] = name;
      }
      const teaching = event.type === 'teaching' ? event : event.type === 'dialogue' ? event.teaching : undefined;
      if (teaching) {
        const name = `teaching-${teaching.startFrame}.png`;
        await writeFile(join(publicDir, name), teachingImage(teaching.words));
        teachingLabels[String(teaching.startFrame)] = name;
      }
    }
  }
  const inputProps: RenderProps = {timeline, assets: manifest, captions, teachingLabels};
  const browserExecutable = process.env.CHROME_PATH ?? null;
  const timeoutSetting = process.env.REMOTION_BROWSER_TIMEOUT_MS;
  const timeoutInMilliseconds = timeoutSetting === undefined ? undefined : Number(timeoutSetting);
  if (timeoutSetting !== undefined &&
      (!/^\d+$/.test(timeoutSetting) || Number(timeoutSetting) < 1 || Number(timeoutSetting) > 2_147_483_647)) {
    throw new Error('REMOTION_BROWSER_TIMEOUT_MS must be a positive integer in milliseconds (maximum 2147483647)');
  }
  const serveUrl = await bundle({
    entryPoint: fileURLToPath(new URL('../render/index.js', import.meta.url)),
    outDir: join(job, 'bundle'), publicDir, onProgress: () => {},
  });
  const composition = await selectComposition({serveUrl, id: 'Episode', inputProps, browserExecutable, timeoutInMilliseconds});
  let progress = -1;
  await renderMedia({
    serveUrl, composition, inputProps, browserExecutable, timeoutInMilliseconds, outputLocation: output,
    codec: 'h264', pixelFormat: 'yuv420p', colorSpace: 'bt709', muted: true, crf: 18, concurrency: 4,
    onProgress: ({progress: fraction}) => {
      const percent = Math.floor(fraction * 10) * 10;
      if (percent > progress) {
        progress = percent;
        console.log(`[picture] ${percent}%`);
        onProgress?.('picture', percent, 100);
      }
    },
  });
}

async function publish(job: string, video: string, timeline: string, out: string, sidecar: string) {
  const backup = join(job, 'previous-timeline.json');
  let hadTimeline: boolean;
  try {
    await copyFile(sidecar, backup);
    hadTimeline = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    hadTimeline = false;
  }
  await rename(timeline, sidecar);
  try {
    await rename(video, out);
  } catch (error) {
    try {
      if (hadTimeline) await rename(backup, sidecar);
      else await rm(sidecar);
    } catch (rollbackError) {
      throw new AggregateError([error, rollbackError], `Publishing video failed, followed by timeline rollback failure: ${String(error)}; ${String(rollbackError)}`);
    }
    throw error;
  }
}

export async function renderEpisode(options: Options) {
  options.onProgress?.('validate');
  const {script, assets, captions, catalog, voiceKeys} = await prepareEpisode(options.file, options.assetFile, options.config);
  console.log(`[validate] ${options.file}: ${script.scenes.length} scene(s), ${captions.size} dialogue(s)`);
  const used = new Set(voiceKeys.values());
  const adapterName = options.voice ?? 'voicevox';
  options.onProgress?.('voice', 0, captions.size);
  const adapter = await setupVoice(adapterName, options.config, used, catalog);
  const destination = resolve(options.out);
  await mkdir(dirname(destination), {recursive: true});
  const root = await realpath(dirname(destination));
  const out = join(root, basename(destination));
  const sidecar = join(root, basename(out, extname(out)) + '.timeline.json');
  const lock = out + '.lock';
  const handle = await open(lock, 'wx').catch(error => {
    if (error.code === 'EEXIST') throw new Error(`Output is locked: ${out}`);
    throw error;
  });
  try {
    const work = join(root, '.animation-work');
    await mkdir(work, {recursive: true});
    const job = await mkdtemp(join(work, 'job-'));
    const audio = join(job, 'audio');
    await mkdir(audio);
    try {
      const clips = new Map<string, MeasuredAudio>();
      const cache = voiceCacheDir();
      for (const voiceKey of used) {
        const [position] = [...voiceKeys].find(([, key]) => key === voiceKey)!;
        const [sceneIndex, beatIndex] = position.split(':').map(Number);
        try {
          await adapter.check(voiceKey);
        } catch (error) {
          throw new VoiceFailure(`${options.file} /scenes/${sceneIndex}/beats/${beatIndex} scene=${script.scenes[sceneIndex].id} beat=${beatIndex} voice=${voiceKey}: ${String(error)}`);
        }
      }
      for (const [sceneIndex, scene] of script.scenes.entries()) {
        for (const [index, beat] of scene.beats.entries()) {
          if (beat.type !== 'dialogue') continue;
          const voiceKey = voiceKeys.get(`${sceneIndex}:${index}`)!;
          const target = join(audio, `${sceneIndex}-${index}.wav`);
          const label = `${options.file} /scenes/${sceneIndex}/beats/${index} scene=${scene.id} beat=${index} voice=${voiceKey}`;
          try {
            console.log(`[voice] ${label}`);
            const {sampleCount, mouthFrames, cacheHit} = await adapter.obtain(beat.spokenJa ?? beat.ja, voiceKey, target, cache);
            console.log(`[voice] ${cacheHit ? 'cache hit' : adapterName} ${sampleCount} samples`);
            clips.set(`${sceneIndex}:${index}`, {sampleCount, mouthFrames, audioPath: relative(root, target).replaceAll('\\', '/')});
            options.onProgress?.('voice', clips.size, captions.size);
          } catch (error) {
            throw new VoiceFailure(`${label}: ${String(error)}`);
          }
        }
      }
      options.onProgress?.('timeline');
      const timeline = compileTimeline(script, clips, captions, voiceKeys);
      const stagedTimeline = join(job, 'episode.timeline.json');
      await writeFile(stagedTimeline, JSON.stringify(timeline, null, 2) + '\n');
      const pcm = join(job, 'track.pcm');
      const picture = join(job, 'picture.mp4');
      await buildAudio(timeline, root, pcm);
      console.log(`[picture] ${timeline.totalFrames} frames`);
      options.onProgress?.('picture', 0, 100);
      await renderPicture(job, assets, timeline, picture, options.onProgress);
      const video = join(job, 'episode.mp4');
      console.log('[mux] H.264 + AAC');
      options.onProgress?.('mux');
      await run(ffmpeg(), ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', picture,
        '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', pcm,
        '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
        '-af', masteringFilter(timeline.totalFrames * SAMPLES_PER_FRAME, clips.size > 0),
        '-c:a', 'aac', '-ar', String(SAMPLE_RATE), '-ac', '2', '-b:a', '192k', '-disposition:a:0', 'default',
        '-metadata', `title=${script.title}`,
        ...(adapter.credits.length ? ['-metadata', `comment=${adapter.credits.join(' / ')}`] : []),
        '-movie_timescale', String(SAMPLE_RATE), '-movflags', '+faststart', video]);
      options.onProgress?.('verify');
      const inspection = await probe(video, timeline.totalFrames);
      if (clips.size) await checkAudibility(video);
      await writeFile(join(job, 'ffprobe.json'), JSON.stringify(inspection, null, 2) + '\n');
      await publish(job, video, stagedTimeline, out, sidecar);
      await Promise.all(['bundle', 'public', 'previous-timeline.json', basename(pcm), basename(picture)]
        .map(name => rm(join(job, name), {force: true, recursive: name === 'bundle' || name === 'public'})))
        .catch(error => console.warn(`[render] staging cleanup: ${String(error)}`));
      console.log(`[done] ${out} (${timeline.totalFrames} frames); timeline ${sidecar}`);
    } catch (error) {
      console.error(`[diagnostics] ${job}`);
      throw error;
    }
  } finally {
    await handle.close();
    await rm(lock);
  }
}
