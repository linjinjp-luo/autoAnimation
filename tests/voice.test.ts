import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'node:test';
import {promisify} from 'node:util';
import {wavHeader} from '../src/timeline/index.js';
import {setupVoice} from '../src/voice/index.js';

const exec = promisify(execFile);

test('VOICEVOX retry, cache identity, corruption recovery, invalid input and CLI timeout', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'animation-voice-'));
  const cache = join(dir, 'cache');
  const config = join(dir, 'voices.json');
  const timeoutConfig = join(dir, 'timeout-voices.json');
  const output = join(dir, 'old.mp4');
  const clip = join(dir, 'clip.wav');
  const pcm = Buffer.alloc(3218);
  for (let offset = 0; offset < pcm.length; offset += 2) pcm.writeInt16LE(3000, offset);
  const validWave = Buffer.concat([wavHeader(pcm.length), pcm]);
  let behavior: 'retry' | 'ok' | 'bad' | 'timeout' = 'retry';
  let queryCalls = 0;
  let syntheses = 0;
  let lastBody = '';
  let lastText: string | null = null;
  let available = [2, 11];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    if (url.pathname === '/speakers') {
      res.writeHead(200, {'Content-Type': 'application/json'})
        .end(JSON.stringify([{styles: available.map(id => ({id, type: id === 2 ? 'streaming_talk' : 'talk'}))}]));
      return;
    }
    if (url.pathname === '/audio_query') {
      queryCalls++;
      lastText = url.searchParams.get('text');
      if (behavior === 'timeout') return;
      if (behavior === 'bad') { res.writeHead(422).end(); return; }
      if (behavior === 'retry') { behavior = 'ok'; res.writeHead(503).end(); return; }
      res.writeHead(200, {'Content-Type': 'application/json'}).end('{"speedScale":1}');
      return;
    }
    if (url.pathname === '/synthesis') {
      syntheses++;
      let body = '';
      for await (const chunk of req) body += chunk.toString();
      lastBody = body;
      res.end(validWave);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', done);
  });
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const url = `http://127.0.0.1:${address.port}`;
    const settings = {cacheVersion: 'test-v1', voices: {mika: {speaker: 2, speed: .91}, ren: {speaker: 11, speed: 1}}};
    await writeFile(config, JSON.stringify(settings));
    await writeFile(timeoutConfig, JSON.stringify({...settings, timeoutMs: 1000}));
    const env = {...process.env, VOICEVOX_URL: url, ANIMATION_CACHE_DIR: cache};
    const old = process.env.VOICEVOX_URL;
    process.env.VOICEVOX_URL = url;
    try {
      const adapter = await setupVoice('voicevox', config, new Set(['mika']));
      const first = await adapter.obtain('いちまい', 'mika', clip, cache);
      assert.equal(first.sampleCount, 1609);
      assert.equal(first.cacheHit, false);
      assert.equal(queryCalls, 2);
      assert.equal(syntheses, 1);
      assert.equal(lastText, 'いちまい');
      assert.equal(JSON.parse(lastBody).speedScale, .91);
      assert.equal((await adapter.obtain('いちまい', 'mika', clip, cache)).cacheHit, true);
      assert.equal(syntheses, 1);
      const [cached] = await readdir(cache);
      await writeFile(join(cache, cached), 'oops');
      assert.equal((await adapter.obtain('いちまい', 'mika', clip, cache)).cacheHit, false);
      assert.equal(syntheses, 2);
      const silent = Buffer.alloc(pcm.length);
      await writeFile(join(cache, cached), Buffer.concat([wavHeader(silent.length), silent]));
      assert.equal((await adapter.obtain('いちまい', 'mika', clip, cache)).cacheHit, false);
      assert.equal(syntheses, 3);
      behavior = 'bad';
      await assert.rejects(adapter.obtain('bad', 'mika', clip, cache), /attempt 1: HTTP 422/);
      const oldClip = Buffer.from('preexisting output sentinel');
      const sidecar = join(dir, 'old.timeline.json');
      await writeFile(output, oldClip);
      await writeFile(sidecar, oldClip);
      behavior = 'timeout';
      const before = queryCalls;
      const args = ['.build/src/cli/index.js', 'render', 'examples/episode-01.json', '--assets', 'assets/manifest.json',
        '--out', output, '--voice-config', config];
      const invalidFile = join(dir, 'bad.json');
      const invalid = JSON.parse(await readFile('examples/episode-01.json', 'utf8'));
      invalid.scenes[0].beats[0].action = 'jump';
      await writeFile(invalidFile, JSON.stringify(invalid));
      const invalidArgs = [...args];
      invalidArgs[2] = invalidFile;
      await assert.rejects(exec(process.execPath, invalidArgs, {env}), (error: unknown) => {
        const failure = error as {code: number; stderr: string};
        assert.equal(failure.code, 2);
        assert.match(failure.stderr, /\[validate\].*\/scenes\/0\/beats\/0\/action/);
        return true;
      });
      assert.equal(queryCalls, before);
      available = [2];
      await assert.rejects(exec(process.execPath, args, {env}), (error: unknown) => {
        const failure = error as {code: number; stderr: string};
        assert.equal(failure.code, 3);
        assert.match(failure.stderr, /voice=ren.*style 11 is unavailable/);
        return true;
      });
      assert.equal(queryCalls, before);
      available = [2, 11];
      await assert.rejects(exec(process.execPath, args.with(-1, timeoutConfig), {env}), (error: unknown) => {
        const failure = error as {code: number; stderr: string};
        assert.equal(failure.code, 3);
        assert.match(failure.stderr, /\[voice\].*\/scenes\/0\/beats\/0.*scene=checkout.*attempt 2: timeout/);
        return true;
      });
      assert.equal(queryCalls, before + 2);
      assert.deepEqual(await readFile(output), oldClip);
      assert.deepEqual(await readFile(sidecar), oldClip);
      assert.ok(!(await readdir(dir)).includes('old.mp4.lock'));
      behavior = 'ok';
      assert.equal((await adapter.obtain('いらっしゃいませ。', 'mika', clip, cache)).sampleCount, 1609);
    } finally {
      if (old === undefined) delete process.env.VOICEVOX_URL;
      else process.env.VOICEVOX_URL = old;
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
    await rm(dir, {force: true, recursive: true});
  }
});
