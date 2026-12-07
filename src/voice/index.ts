import {createHash, randomUUID} from 'node:crypto';
import {copyFile, mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {lookup} from '../assets/index.js';
import {ffmpeg, run} from '../export/process.js';
import {Invalid, loadJson, text} from '../script/schema.js';
import {analyzeWav, SAMPLE_RATE, wavHeader} from '../timeline/index.js';

export const ageGroups = ['adult', 'childlike'] as const;
export const voicePresentations = ['masculine', 'feminine', 'neutral'] as const;
const settingsSchema = z.object({
  baseUrl: z.string().url().optional(),
  timeoutMs: z.number().int().min(1).max(300000).default(30000),
  cacheVersion: text.optional(),
  voices: z.record(z.object({
    provider: z.literal('voicevox').default('voicevox'), speaker: z.number().int().nonnegative(),
    speed: z.number().min(0.5).max(2), ageGroup: z.enum(ageGroups).optional(),
    voicePresentation: z.enum(voicePresentations).optional(), label: text.optional(), credit: text.optional(),
  }).strict()),
}).strict();
type Settings = z.output<typeof settingsSchema>;
type Voice = Settings['voices'][string];
export type Adapter = 'fixture' | 'voicevox';
export type VoiceCatalog = Awaited<ReturnType<typeof loadVoiceCatalog>>;
const speakerSchema = z.array(z.object({
  styles: z.array(z.object({id: z.number().int(), type: z.string().optional()})),
}));

export class VoiceFailure extends Error {
  readonly exitCode = 3;
}

class RequestFailure extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

class Voicevox {
  private engineVersion?: Promise<string>;
  private availableStyles?: Promise<Set<number>>;
  private readonly url: URL;

  constructor(private readonly settings: Settings, file: string) {
    try {
      this.url = new URL(process.env.VOICEVOX_URL || settings.baseUrl || 'http://127.0.0.1:50021');
      if (!['http:', 'https:'].includes(this.url.protocol)) throw new Error('Expected HTTP(S) URL');
    } catch (error) {
      throw new Invalid(file, ['baseUrl'], String(error));
    }
  }

  private async request<T>(endpoint: string, decode: (response: Response) => Promise<T>,
    options?: RequestInit, params?: Record<string, string>): Promise<T> {
    const url = new URL(this.url);
    url.pathname = url.pathname.replace(/\/$/, '') + endpoint;
    if (params) url.search = new URLSearchParams(params).toString();
    for (let attempt = 1; ; attempt++) {
      try {
        const signal = AbortSignal.timeout(this.settings.timeoutMs);
        let response: Response;
        try {
          response = await fetch(url, {...options, signal, redirect: 'error'});
        } catch (error) {
          throw new RequestFailure(signal.aborted ? `timeout after ${this.settings.timeoutMs}ms` : String((error as Error).cause ?? error), true);
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw new RequestFailure(`HTTP ${response.status}`, [408, 429, 500, 502, 503, 504].includes(response.status));
        }
        try {
          return await decode(response);
        } catch (error) {
          if (signal.aborted) throw new RequestFailure(`timeout after ${this.settings.timeoutMs}ms`, true);
          throw new RequestFailure(String(error), error instanceof TypeError);
        }
      } catch (error) {
        if (!(error instanceof RequestFailure) || !error.retryable || attempt === 2) {
          throw new Error(`VOICEVOX ${url.origin}${url.pathname}, attempt ${attempt}: ${(error as Error).message}`);
        }
        console.warn(`[voice] ${endpoint}: ${error.message}; retrying once`);
      }
    }
  }

  identity() {
    return this.engineVersion ??= this.settings.cacheVersion
      ? Promise.resolve(`manual:${this.url.origin}${this.url.pathname}:${this.settings.cacheVersion}`)
      : this.request('/version', async response => {
        const version: unknown = await response.json();
        if (typeof version !== 'string' || !version) throw new Error('Invalid version response');
        return `${this.url.origin}${this.url.pathname}:${version}`;
      });
  }

  async check(voice: Voice) {
    const styles = await (this.availableStyles ??= this.request('/speakers', async response => {
      const speakers = speakerSchema.parse(await response.json());
      return new Set(speakers.flatMap(speaker => speaker.styles)
        .filter(style => style.type === undefined || style.type === 'talk' || style.type === 'streaming_talk')
        .map(style => style.id));
    }));
    if (!styles.has(voice.speaker)) throw new Error(`VOICEVOX style ${voice.speaker} is unavailable for speech synthesis`);
  }

  async synthesize(ja: string, voice: Voice) {
    const speaker = String(voice.speaker);
    const query = await this.request('/audio_query', async response => {
      const data: unknown = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid audio query');
      return data;
    }, {method: 'POST'}, {speaker, text: ja});
    return this.request('/synthesis', async response => Buffer.from(await response.arrayBuffer()), {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...query, speedScale: voice.speed}),
    }, {speaker});
  }
}

function fixtureWav(ja: string, voice: Voice) {
  const count = Math.round(SAMPLE_RATE * (0.44 + [...ja].length * 0.155) / voice.speed) + 13;
  const pcm = Buffer.alloc(count * 2);
  const frequency = 170 + (voice.speaker % 9) * 23;
  for (let i = 0; i < count; i++) {
    const time = i / SAMPLE_RATE;
    const syllable = Math.sin(Math.PI * ((time * 5) % 1)) ** 3;
    const envelope = Math.max(0, Math.min(1, time * 20, (count / SAMPLE_RATE - time) * 20));
    const amplitude = time % 0.98 > 0.81 ? 0 : (time % .63 < .35 ? .8 : .24);
    const sample = Math.sin(time * frequency * 2 * Math.PI) * syllable * envelope * amplitude;
    pcm.writeInt16LE(Math.round(sample * 4400), i * 2);
  }
  return Buffer.concat([wavHeader(pcm.length), pcm]);
}

export async function loadVoiceCatalog(config?: string) {
  const file = config ?? fileURLToPath(new URL('../../../assets/voices.json', import.meta.url));
  const settings = await loadJson(file, settingsSchema);
  return {file, settings};
}

export const voiceCacheDir = () => resolve(process.env.ANIMATION_CACHE_DIR || '.animation-cache');

function measureSpeech(bytes: Buffer) {
  const recording = analyzeWav(bytes);
  if (recording.peakRms < .008) throw new Error('Dialogue WAV contains no audible speech');
  return recording;
}

export async function setupVoice(adapter: Adapter, config: string | undefined, used: Set<string>, catalog?: VoiceCatalog) {
  const {file, settings} = catalog ?? await loadVoiceCatalog(config);
  for (const key of used) {
    if (!lookup(settings.voices, key)) throw new Invalid(file, ['voices', key], 'Missing voice configuration');
  }
  const engine = adapter === 'voicevox' ? new Voicevox(settings, file) : undefined;
  const credits = engine
    ? [...new Set([...used].map(key => settings.voices[key].credit).filter(credit => credit !== undefined))]
    : [];
  return {credits, async check(voiceKey: string) {
    if (engine) await engine.check(settings.voices[voiceKey]);
  }, async obtain(ja: string, voiceKey: string, target: string, cacheDir: string) {
    const voice = settings.voices[voiceKey];
    const identity = engine ? await engine.identity() : 'fixture-v1';
    const cacheKey = createHash('sha256')
      .update(JSON.stringify([adapter, identity, voice.speaker, voice.speed, ja, 'pcm-s16le-48000-mono-v1'])).digest('hex');
    await mkdir(cacheDir, {recursive: true});
    const cached = join(cacheDir, cacheKey + '.wav');
    let hit: ReturnType<typeof measureSpeech> & {bytes: Buffer} | undefined;
    try {
      const bytes = await readFile(cached);
      hit = {...measureSpeech(bytes), bytes};
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn(`[voice] refreshing unreadable or invalid cache: ${cached}`);
    }
    if (hit) {
      const {bytes, ...recording} = hit;
      await writeFile(target, bytes);
      return {...recording, cacheHit: true};
    }
    let bytes: Buffer;
    if (engine) {
      const raw = target + '.source.wav';
      await writeFile(raw, await engine.synthesize(ja, voice));
      await run(ffmpeg(), ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', raw, '-vn',
        '-ac', '1', '-ar', String(SAMPLE_RATE), '-c:a', 'pcm_s16le', target]);
      bytes = await readFile(target);
    } else {
      bytes = fixtureWav(ja, voice);
      await writeFile(target, bytes);
    }
    const recording = measureSpeech(bytes);
    if (engine) await rm(target + '.source.wav');
    const staging = join(cacheDir, `${cacheKey}.${randomUUID()}.tmp`);
    try {
      await copyFile(target, staging);
      await rename(staging, cached);
    } finally {
      await rm(staging, {force: true});
    }
    return {...recording, cacheHit: false};
  }};
}

export async function previewVoice(voiceKey: string, ja: string, out: string, config?: string) {
  const catalog = await loadVoiceCatalog(config);
  if (!lookup(catalog.settings.voices, voiceKey)) throw new Invalid('arguments', ['voice'], `Unknown voice preset ${voiceKey}`);
  const voice = await setupVoice('voicevox', config, new Set([voiceKey]), catalog);
  const target = resolve(out);
  await mkdir(dirname(target), {recursive: true});
  const staging = join(dirname(target), `voice-preview-${randomUUID()}.wav`);
  try {
    try {
      await voice.check(voiceKey);
      await voice.obtain(ja, voiceKey, staging, voiceCacheDir());
    } catch (error) {
      throw new VoiceFailure(`preview voice=${voiceKey}: ${String(error)}`);
    }
    await rename(staging, target);
  } finally {
    await Promise.all([rm(staging, {force: true}), rm(staging + '.source.wav', {force: true})]);
  }
}
