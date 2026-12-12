import {createReadStream} from 'node:fs';
import {mkdir, readFile, rename, stat, writeFile} from 'node:fs/promises';
import {createServer, type IncomingMessage, type ServerResponse} from 'node:http';
import {resolve, join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import {loadImage} from '@napi-rs/canvas';
import {z} from 'zod';
import {loadAssets, type Manifest} from '../assets/index.js';
import {prepareDraft} from '../export/prepare.js';
import {renderEpisode, type RenderStage} from '../export/index.js';
import {loadVoiceCatalog, previewVoice} from '../voice/index.js';
import {generateDraft, suggestPerformance, testAiConnection, type Catalog} from './ai.js';
import {adminDataDirectory, aiSettings, candidateAiSettings, candidateProfile, configuredProfile, loadAiSettings, modelConnection,
  publicAiSettings, publicProfiles, removeProfile, saveAiSettings, saveProfile} from './ai-settings.js';
import {fetchOfficialModels} from './ai-models.js';
import {createAdminAuth} from './admin-auth.js';

type Job = {state: 'running' | 'done' | 'failed'; stage: RenderStage; completed?: number; total?: number; error?: string};
const assetsRoot = resolve('assets');
const dataRoot = resolve('out/workbench');
const userRoot = join(assetsRoot, '.workbench');
const merged = join(assetsRoot, '.workbench-manifest.json');
const bundled = await build({entryPoints: [resolve('.build/src/web/client.js')], bundle: true, write: false,
  platform: 'browser', target: 'chrome110', define: {'process.env.NODE_ENV': '"production"'}, jsx: 'automatic'});
const css = await readFile(resolve('src/web/style.css'));
const jobs = new Map<string, Job>();
const previews = new Map<string, string>();
let manifestFile = join(assetsRoot, 'manifest.json');
let upload = Promise.resolve();
let loadedAssets: ReturnType<typeof loadAssets> | undefined;
function assets() {
  return loadedAssets ??= loadAssets(manifestFile).catch(error => {loadedAssets = undefined; throw error;});
}

async function registry(): Promise<Record<string, {voiceKey: string; image: string; label: string}>> {
  try { return JSON.parse(await readFile(join(userRoot, 'registry.json'), 'utf8')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw error; }
}
async function loadRegistry() {
  const custom = await registry();
  if (!Object.keys(custom).length) return;
  const original: Manifest = JSON.parse(await readFile(join(assetsRoot, 'manifest.json'), 'utf8'));
  for (const [id, {voiceKey, image}] of Object.entries(custom)) original.characters[id] = {voiceKey, image};
  await writeFile(merged + '.tmp', JSON.stringify(original), 'utf8');
  await rename(merged + '.tmp', merged);
  manifestFile = merged;
  loadedAssets = undefined;
}
await loadRegistry();
await loadAiSettings();
await mkdir(dataRoot, {recursive: true});

function send(res: ServerResponse, body: string | Uint8Array, type: string, status = 200) {
  res.writeHead(status, {'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store'});
  res.end(body);
}
const json = (res: ServerResponse, value: unknown, status = 200) => send(res, JSON.stringify(value), 'application/json; charset=utf-8', status);

async function input(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('请发送 JSON');
  let total = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 6_000_000) throw new Error('请求过大');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

async function catalog(): Promise<Catalog> {
  const [{manifest, profiles}, {settings}, custom] = await Promise.all([assets(), loadVoiceCatalog(), registry()]);
  const image = (name: string) => `/api/art?name=${encodeURIComponent(name)}`;
  return {
    characters: Object.entries(manifest.characters).map(([id, actor]) => ({id, label: profiles?.[id]?.displayName ?? custom[id]?.label ?? id,
      voice: actor.voiceKey, gesture: 'gesture' in actor && !!actor.gesture, expressions: 'expressions' in actor ? Object.keys(actor.expressions) : [],
      poses: 'poses' in actor ? Object.keys(actor.poses ?? {}) : [],
      image: image('image' in actor ? actor.image : actor.expressions.neutral)})),
    props: Object.entries(manifest.props).map(([id, item]) => ({id, image: image(item.image)})),
    backgrounds: Object.entries(manifest.backgrounds).map(([id, item]) => ({id, locationTags: item.locationTags ?? [], maxCast: item.maxCast ?? 2, image: image(item.base)})),
    voices: Object.entries(settings.voices).map(([id, voice]) => ({id, label: voice.label ?? id,
      ageGroup: voice.ageGroup, voicePresentation: voice.voicePresentation})),
  };
}

async function registerPortrait(raw: unknown) {
  const portrait = z.object({label: z.string().trim().min(1).max(50), voice: z.string(), png: z.string().max(5_600_000)}).parse(raw);
  const data = Buffer.from(portrait.png, 'base64');
  if (data.length < 33 || data.length > 4_000_000 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      data.subarray(12, 16).toString() !== 'IHDR' || data.readUInt32BE(16) > 4096 || data.readUInt32BE(20) > 4096) throw new Error('请选择最大 4 MB、4096×4096 的 PNG');
  await loadImage(data);
  if (!(await catalog()).voices.some(voice => voice.id === portrait.voice)) throw new Error('声线不存在');
  const id = `custom-${randomUUID()}`;
  const save = upload.then(async () => {
    await mkdir(userRoot, {recursive: true});
    const saved = await registry();
    saved[id] = {voiceKey: portrait.voice, image: `.workbench/${id}.png`, label: portrait.label};
    await writeFile(join(userRoot, `${id}.png`), data);
    await writeFile(join(userRoot, 'registry.tmp'), JSON.stringify(saved), 'utf8');
    await rename(join(userRoot, 'registry.tmp'), join(userRoot, 'registry.json'));
    await loadRegistry();
  });
  upload = save.catch(() => {});
  await save;
  return {id, catalog: await catalog()};
}

async function media(req: IncomingMessage, res: ServerResponse, file: string, type: string) {
  const meta = await stat(file);
  const range = req.headers.range;
  const headers = {'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff'};
  if (range) {
    const part = /^bytes=(\d*)-(\d*)$/.exec(range);
    const start = !part ? -1 : part[1] ? Number(part[1]) : Math.max(0, meta.size - Number(part[2]));
    const end = part?.[1] && part[2] ? Math.min(meta.size - 1, Number(part[2])) : meta.size - 1;
    if (start < 0 || start > end) { res.writeHead(416, {'Content-Range': `bytes */${meta.size}`}).end(); return; }
    res.writeHead(206, {...headers, 'Content-Range': `bytes ${start}-${end}/${meta.size}`, 'Content-Length': end - start + 1});
    createReadStream(file, {start, end}).pipe(res);
  } else {
    res.writeHead(200, {...headers, 'Content-Length': meta.size});
    createReadStream(file).pipe(res);
  }
}

const port = Number(process.env.ANIMATION_PORT ?? '4173');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ANIMATION_PORT must be between 1 and 65535');
const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>日语动画工作台</title><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>';

async function route(req: IncomingMessage, res: ServerResponse) {
  if (!hosts.has(req.headers.host ?? '') || (req.headers.origin && !hosts.has(new URL(req.headers.origin).host))) {
    return json(res, {error: '工作台仅允许本机访问'}, 403);
  }
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  const path = url.pathname;
  if (req.method === 'GET') {
    if (path === '/') return send(res, html, 'text/html; charset=utf-8');
    if (path === '/app.js') return send(res, bundled.outputFiles[0].contents, 'text/javascript; charset=utf-8');
    if (path === '/style.css') return send(res, css, 'text/css; charset=utf-8');
    if (path === '/api/catalog') return json(res, {catalog: await catalog(), ai: !!aiSettings()});
    if (path === '/api/sample') return send(res, await readFile(resolve('examples/workbench-family.json')), 'application/json; charset=utf-8');
    if (path === '/api/dialogue') return send(res, await readFile(resolve('examples/workbench-dialogue.txt')), 'text/plain; charset=utf-8');
    if (path === '/api/art') {
      const {sources} = await assets();
      const file = sources.get(url.searchParams.get('name') ?? '');
      if (file) return media(req, res, file, 'image/png');
    }
    const preview = /^\/api\/preview\/([\da-f-]{36})$/.exec(path);
    if (preview && previews.has(preview[1])) return media(req, res, previews.get(preview[1])!, 'audio/wav');
    const match = /^\/api\/jobs\/([\da-f-]{36})(?:\/(video|timeline|script))?$/.exec(path);
    if (match) {
      const [, id, artifact] = match;
      const dir = join(dataRoot, id);
      const disk = async () => JSON.parse(await readFile(join(dir, 'status.json'), 'utf8')) as Job;
      const status = jobs.get(id) ?? await disk().catch(() => undefined);
      if (!status) return json(res, {error: '任务不存在'}, 404);
      if (!artifact) return json(res, status.state === 'running' && !jobs.has(id) ? {...status, state: 'failed', error: '本地服务重启，任务已中断。'} : status);
      if (status.state !== 'done') return json(res, {error: '任务尚未完成'}, 409);
      if (artifact === 'video') return media(req, res, join(dir, 'episode.mp4'), 'video/mp4');
      return media(req, res, join(dir, artifact === 'timeline' ? 'episode.timeline.json' : 'episode.json'), 'application/json; charset=utf-8');
    }
  }
  if (req.method === 'POST') {
    const raw = z.record(z.unknown()).parse(await input(req));
    if (path === '/api/ai') return json(res, await generateDraft(z.string().max(16000).parse(raw.text), await catalog()));
    if (path === '/api/suggest') {
      const {script} = await prepareDraft(raw.script, manifestFile);
      if (script.schemaVersion !== 2) throw new Error('请先打开工作台剧本');
      const scene = script.scenes[z.number().int().nonnegative().parse(raw.scene)];
      const line = scene?.beats[z.number().int().nonnegative().parse(raw.beat)];
      if (line?.type !== 'dialogue') throw new Error('请选择一条台词');
      const performance = await suggestPerformance(z.string().trim().min(1).max(2000).parse(raw.instruction), scene, line, await catalog());
      line.performance = performance as typeof line.performance;
      const validated = await prepareDraft(script, manifestFile);
      if (validated.script.schemaVersion !== 2) throw new Error('剧本格式错误');
      const accepted = validated.script.scenes[Number(raw.scene)].beats[Number(raw.beat)];
      return json(res, {performance: accepted.type === 'dialogue' ? accepted.performance : undefined});
    }
    if (path === '/api/validate') return json(res, {script: (await prepareDraft(raw.script, manifestFile)).script});
    if (path === '/api/preview') {
      const text = z.string().trim().min(1).max(600).parse(raw.text);
      const voice = z.string().min(1).parse(raw.voice);
      const id = randomUUID();
      const file = join(dataRoot, `${id}.wav`);
      await previewVoice(voice, text, file);
      previews.set(id, file);
      return json(res, {url: `/api/preview/${id}`});
    }
    if (path === '/api/jobs') {
      if ([...jobs.values()].some(job => job.state === 'running')) return json(res, {error: '已有视频在生成'}, 409);
      const id = randomUUID();
      const status: Job = {state: 'running', stage: 'validate'};
      jobs.set(id, status);
      const assetFile = manifestFile;
      const dir = join(dataRoot, id);
      const snapshot = join(dir, 'episode.json');
      const save = () => writeFile(join(dir, 'status.json'), JSON.stringify(status));
      await mkdir(dir, {recursive: true});
      await save();
      void (async () => {
        try {
          const {script} = await prepareDraft(raw.script, assetFile);
          await writeFile(snapshot, JSON.stringify(script, null, 2) + '\n', 'utf8');
          await renderEpisode({file: snapshot, assetFile, out: join(dir, 'episode.mp4'),
            onProgress: (stage, completed, total) => Object.assign(status, {stage, completed, total})});
          status.state = 'done';
        } catch (error) {
          status.state = 'failed'; status.error = error instanceof Error ? error.message : String(error);
        }
        await save();
      })().catch(error => console.error(error));
      return json(res, {id}, 202);
    }
  }
  return json(res, {error: '未找到页面或文件'}, 404);
}

createServer((req, res) => {
  void route(req, res).catch(error => {
    if (res.headersSent) { res.destroy(); return; }
    json(res, {error: error instanceof Error ? error.message : String(error)}, 400);
  });
}).listen(port, '127.0.0.1', () => console.log(`日语动画工作台 http://127.0.0.1:${port}`));

{
  const auth = await createAdminAuth(adminDataDirectory, process.env.ANIMATION_ADMIN_PASSWORD);
  const adminPort = Number(process.env.ANIMATION_ADMIN_PORT ?? '4174');
  if (!Number.isInteger(adminPort) || adminPort < 1 || adminPort > 65535 || adminPort === port) {
    throw new Error('ANIMATION_ADMIN_PORT 必须是与创作工作台不同的有效端口');
  }
  const adminHosts = new Set([`127.0.0.1:${adminPort}`, `localhost:${adminPort}`]);
  const adminBundle = await build({entryPoints: [resolve('.build/src/web/admin-client.js')], bundle: true, write: false,
    platform: 'browser', target: 'chrome110', define: {'process.env.NODE_ENV': '"production"'}});
  const page = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>运营管理</title><link rel="stylesheet" href="/ops/style.css"></head><body><div id="root"></div><script type="module" src="/ops/app.js"></script></body></html>';
  let configuring = false;

  async function adminRoute(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host ?? '';
    const fetchSite = req.headers['sec-fetch-site'];
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (!adminHosts.has(host)) return json(res, {error: '运营管理仅允许同源访问'}, 403);
    const path = new URL(req.url ?? '/', `http://${host}`).pathname;
    if (req.method === 'GET') {
      if (path === '/') {res.writeHead(302, {Location: '/ops/', 'Cache-Control': 'no-store'}).end(); return;}
      if (path === '/ops/') return send(res, page, 'text/html; charset=utf-8');
      if (path === '/ops/app.js') return send(res, adminBundle.outputFiles[0].contents, 'text/javascript; charset=utf-8');
      if (path === '/ops/style.css') return send(res, css, 'text/css; charset=utf-8');
    }
    if ((req.headers.origin && req.headers.origin !== `http://${host}`) ||
        (fetchSite && fetchSite !== 'none' && fetchSite !== 'same-origin')) return json(res, {error: '运营管理仅允许同源访问'}, 403);
    if (req.method === 'GET' && path === '/ops/api/account') return json(res, {initialized: auth.initialized()});
    if (req.method === 'POST' && path === '/ops/api/login') {
      const body = z.object({password: z.string().max(512)}).strict().parse(await input(req));
      const status = await auth.login(req, res, body.password);
      return json(res, status === 200 ? {ok: true} : {error: status === 429 ? '尝试次数过多，请在一分钟后重试。'
        : status === 409 ? '请先完成管理员首次设置。' : '管理员密码错误。'}, status);
    }
    if (req.method === 'POST' && (path === '/ops/api/setup' || path === '/ops/api/reset' || path === '/ops/api/password')) {
      const password = z.string().min(12, '新密码至少 12 个字符。').max(512);
      let result;
      if (path === '/ops/api/password') {
        if (!auth.authorized(req)) return json(res, {error: '请以管理员身份登录'}, 401);
        const body = z.object({currentPassword: z.string().max(512), password}).strict().parse(await input(req));
        result = await auth.changePassword(req, res, body.currentPassword, body.password);
      } else {
        const body = z.object({code: z.string().min(1).max(512), password}).strict().parse(await input(req));
        result = path.endsWith('/setup') ? await auth.setup(res, body.code, body.password) : await auth.reset(res, body.code, body.password);
      }
      return json(res, result.status === 200 ? {recoveryCode: result.recoveryCode} : {
        error: result.status === 429 ? '尝试次数过多，请在一分钟后重试。' : result.status === 409 ? '账户状态已变化，请刷新页面。'
          : path.endsWith('/password') ? '当前密码错误或会话已失效。' : path.endsWith('/setup') ? '初始化码错误。' : '恢复码错误。',
      }, result.status);
    }
    if (!auth.authorized(req)) return json(res, {error: '请以管理员身份登录'}, 401);
    if (req.method === 'GET' && path === '/ops/api/settings') return json(res, {ai: publicAiSettings(), catalog: await catalog(), ...publicProfiles()});
    if (req.method === 'POST') {
      if (path === '/ops/api/logout') {auth.logout(req, res); return json(res, {ok: true});}
      if (path === '/ops/api/portraits') return json(res, await registerPortrait(await input(req)), 201);
      if (path === '/ops/api/ai/models') {
        const connection = modelConnection(await input(req));
        const models = await fetchOfficialModels(connection.provider, connection.workspace, connection.key ?? '');
        return json(res, {models});
      }
      if (['/ops/api/profiles/test', '/ops/api/profiles/save', '/ops/api/profiles/activate', '/ops/api/profiles/delete'].includes(path)) {
        if (configuring) return json(res, {error: '已有配置正在测试，请稍后重试'}, 409);
        configuring = true;
        try {
          const raw = await input(req);
          const action = path.split('/').at(-1);
          if (action === 'save' || action === 'test') {
            const profile = candidateProfile(raw);
            await testAiConnection(profile);
            if (action === 'save') await saveProfile(profile, false);
            return json(res, {ok: true, ...(action === 'save' ? {id: profile.id} : {}), ai: publicAiSettings(), ...publicProfiles()});
          }
          const {id} = z.object({id: z.string().max(128)}).strict().parse(raw);
          if (action === 'activate') {
            const profile = configuredProfile(id);
            await testAiConnection(profile);
            await saveProfile(profile, true);
          } else await removeProfile(id);
          return json(res, {ok: true, ai: publicAiSettings(), ...publicProfiles()});
        } finally {
          configuring = false;
        }
      }
      if (path === '/ops/api/ai/test' || path === '/ops/api/ai/save') {
        if (configuring) return json(res, {error: '已有配置正在测试，请稍后重试'}, 409);
        configuring = true;
        try {
          const candidate = candidateAiSettings(await input(req));
          await testAiConnection(candidate);
          if (path.endsWith('/save')) await saveAiSettings(candidate);
          return json(res, {ok: true, ai: publicAiSettings()});
        } finally {
          configuring = false;
        }
      }
    }
    return json(res, {error: '未找到运营管理接口'}, 404);
  }

  createServer((req, res) => {
    void adminRoute(req, res).catch(error => {
      if (res.headersSent) {res.destroy(); return;}
      json(res, {error: error instanceof Error ? error.message : String(error)}, 400);
    });
  }).listen(adminPort, '127.0.0.1', () => {
    console.log(`运营管理 http://127.0.0.1:${adminPort}/ops/`);
    if (!auth.initialized()) console.log(`首次初始化码文件 ${auth.setupFile}`);
  });
}
