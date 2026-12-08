import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';

const output = resolve('deliverables/v1.3');
const browserProfile = resolve(`out/web-e2e-chrome-${process.pid}`);
const fixture = JSON.parse(await readFile('examples/workbench-family.json', 'utf8'));
const auditOnly = process.argv.includes('--audit-only');
const base = 'http://127.0.0.1:4178';
const chrome = process.env.CHROME_PATH;
assert(chrome, 'Set CHROME_PATH to the Chrome executable');
await mkdir(output, {recursive: true});
await mkdir(browserProfile, {recursive: true});

// Deterministic surrogate for the AI endpoint. VOICEVOX and the render pipeline are real.
let requests = 0;
const model = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const messages = JSON.parse(Buffer.concat(chunks).toString()).messages;
  const input = JSON.parse(messages.at(-1).content);
  assert.equal(req.headers.authorization, 'Bearer workbench-e2e');
  if (++requests === 1) {res.writeHead(429).end(); return;}
  let content;
  if (input.instruction) content = fixture.scenes[0].beats.find(beat => beat.performance?.props?.some(cue => cue.type === 'handoff')).performance;
  else {
    assert(input.catalog.props.some(prop => prop.id === 'family_photo'));
    const translated = new Map(fixture.scenes[0].beats.map(beat => [beat.ja, beat.zh]));
    const names = [...new Set(input.lines.map(line => line.name))];
    content = {title: '家族の写真と中国のお土産', scenes: [{background: 'reception_room',
      cast: names.map(name => ({name, assetId: name === '李' ? 'ren' : name === '田中' ? 'aoi' : 'mika'})),
      lines: input.lines.map(line => ({id: line.id, zh: translated.get(line.ja) ?? '验收译文。',
        ...(line.ja.startsWith('家族の写真') ? {teaching: {term: '写真', reading: 'しゃしん', zh: '照片', pos: 'noun',
          trigger: 'line_start', effect: 'prop_closeup', prop: 'family_photo'}} : {}),
        ...(line.ja.startsWith('スワトウ') ? {teaching: {term: 'ハンカチ', reading: 'はんかち', zh: '手帕', pos: 'noun',
          trigger: 'line_end', effect: 'prop_closeup', prop: 'unavailable-test-prop'}} : {}),
      }))}]};
  }
  res.end(JSON.stringify({choices: [{message: {content: JSON.stringify(content)}}]}));
});
await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
const server = spawn(process.execPath, ['.build/src/web/server.js'], {windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: {
  ...process.env, ANIMATION_PORT: '4178', ANIMATION_AI_MODEL: 'fixture', ANIMATION_AI_API_KEY: 'workbench-e2e',
  ANIMATION_AI_URL: `http://127.0.0.1:${model.address().port}/chat/completions`, ANIMATION_CACHE_DIR: '.animation-cache/v13-acceptance',
}});
let log = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => {log += chunk.toString(); process.stdout.write(chunk);});
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
  `--user-data-dir=${browserProfile}`, '--window-size=1500,1050', 'about:blank'], {windowsHide: true, stdio: 'ignore'});

async function wait(fn, description, timeout = 30_000) {
  const until = Date.now() + timeout;
  for (;;) {
    let value;
    try { value = await fn(); } catch {}
    if (value) return value;
    if (Date.now() > until) throw new Error(`Timed out: ${description}`);
    await pause(400);
  }
}

let socket;
const results = auditOnly ? JSON.parse(await readFile(resolve(output, 'browser-results.json'), 'utf8')) : {};
try {
  const port = (await wait(() => readFile(resolve(browserProfile, 'DevToolsActivePort'), 'utf8'), 'Chrome debugging port')).split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {socket.addEventListener('open', resolve); socket.addEventListener('error', reject);});
  const pending = new Map();
  const browserErrors = [];
  let next = 0;
  socket.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.method === 'Runtime.exceptionThrown') browserErrors.push(data.params.exceptionDetails.text);
    const call = pending.get(data.id);
    if (call) {pending.delete(data.id); if (data.error) call.reject(new Error(data.error.message)); else call.resolve(data.result);}
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, {resolve, reject}); socket.send(JSON.stringify({id, method, params}));
  });
  const evaluate = async expression => {
    const result = await cdp('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const click = label => evaluate(`(() => { const el = [...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}); if(!el || el.disabled) return false; el.click(); return true; })()`);
  const press = label => wait(() => click(label), label);
  const see = (text, selector = 'body') => wait(() => evaluate(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').includes(${JSON.stringify(text)})`), text);
  const select = (label, value) => evaluate(`(() => {const el=[...document.querySelectorAll('select')].find(x=>x.getAttribute('aria-label')===${JSON.stringify(label)}); if(!el) throw Error('select missing'); el.value=${JSON.stringify(value)}; el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const line = fragment => evaluate(`(() => {const el=[...document.querySelectorAll('.line-list button')].find(x=>x.innerText.includes(${JSON.stringify(fragment)})); if(!el) throw Error('line missing'); el.click();})()`);
  const screenshot = async name => {
    const image = await cdp('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
    await writeFile(resolve(output, `${name}.png`), Buffer.from(image.data, 'base64'));
  };
  const draft = () => evaluate("JSON.parse(localStorage.getItem('animation-workbench-v13')).project");
  const fill = (selector, value) => evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)});
    if(!el) throw Error('input missing'); const proto = el.tagName==='TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  const fromUi = async (file, prefix) => {
    const data = await (await fetch(`${base}${file}`)).arrayBuffer();
    await writeFile(resolve(output, prefix), Buffer.from(data));
  };
  async function render(prefix) {
    const previous = await evaluate("document.querySelector('video')?.getAttribute('src') ?? ''");
    const previousJob = await evaluate("JSON.parse(localStorage.getItem('animation-workbench-v13')).job ?? ''");
    await press('生成视频');
    await wait(() => evaluate(`JSON.parse(localStorage.getItem('animation-workbench-v13')).job !== ${JSON.stringify(previousJob)}`), 'new render job');
    await wait(() => evaluate(`(() => {const video=document.querySelector('video')?.getAttribute('src'); return (video && video!==${JSON.stringify(previous)}) || !!document.querySelector('.output .error');})()`), 'video render', 360_000);
    const result = await evaluate("({video:document.querySelector('video')?.getAttribute('src'),error:document.querySelector('.output .error')?.innerText})");
    assert(result.video && result.video !== previous, result.error ?? 'New video missing');
    await wait(() => evaluate("document.querySelector('video').readyState >= 1"), 'video metadata loaded');
    for (const [route, name] of [['video', 'mp4'], ['timeline', 'timeline.json'], ['script', 'json']]) {
      await fromUi(result.video.replace(/video$/, route), `${prefix}.${name}`);
    }
    results[prefix] = result.video;
  }

  await cdp('Page.enable'); await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {width: 1500, height: 1050, deviceScaleFactor: 1, mobile: false});
  await wait(async () => (await fetch(base)).ok, 'web server');
  await cdp('Page.navigate', {url: base});
  await see('从一段对话开始');
  if (auditOnly) {
    const originalId = results['three-actors'].split('/')[3];
    await evaluate(`localStorage.setItem('animation-workbench-v13',JSON.stringify({job:${JSON.stringify(originalId)}}))`);
    await cdp('Page.reload');
    await wait(() => evaluate("document.querySelector('video')?.readyState >= 1"), 'playback of saved job after local server restart');
    await press('打开样例');
    await wait(async () => (await draft())?.scenes[0].cast.length === 3, 'sample ready');
    await select('小野 的站位', 'center');
    const downloads = resolve(browserProfile, 'downloads');
    await mkdir(downloads, {recursive: true});
    await cdp('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads});
    await press('导出 JSON');
    await see('JSON 已导出');
    const exported = resolve(downloads, '日语剧本.json');
    await wait(() => readFile(exported), 'downloaded script');
    await cdp('DOM.enable');
    const tree = await cdp('DOM.getDocument');
    const target = await cdp('DOM.querySelector', {nodeId: tree.root.nodeId, selector: 'header input[type=file]'});
    const imported = await readFile(exported, 'utf8');
    await press('打开样例');
    await wait(async () => (await draft()).scenes[0].cast.find(actor => actor.id === 'ono').position === 'right', 'reset position before import');
    await cdp('DOM.setFileInputFiles', {nodeId: target.nodeId, files: [exported]});
    await wait(async () => (await draft()).scenes[0].cast.find(actor => actor.id === 'ono').position === 'center', 'position restored on import');
    assert.deepEqual(await draft(), JSON.parse(imported));
    await line('すてきですね'); await press('对白');
    const old = (await draft()).scenes[0].beats[3].ja;
    await fill('.line-editor textarea', '');
    await press('生成视频');
    await see('校验剧本与素材失败', '.output');
    assert.equal((await draft()).scenes[0].beats[3].ja, '');
    assert.equal(await evaluate("document.querySelector('video')?.getAttribute('src')"), results['three-actors']);
    await fill('.line-editor textarea', 'そうですね。' + old);
    await render('longer-dialogue');
    const before = JSON.parse(await readFile(resolve(output, 'three-actors.timeline.json'), 'utf8'));
    const after = JSON.parse(await readFile(resolve(output, 'longer-dialogue.timeline.json'), 'utf8'));
    const handoff = timeline => timeline.scenes[0].propChanges.find(cue => cue.type === 'handoff');
    assert(handoff(after).frame > handoff(before).frame);
    results.shiftFrames = handoff(after).frame - handoff(before).frame;
    results.exportReimport = true;
    results.failedRenderKeptPreviousVideo = true;
    await fill('#source', '小野：家族の写真です。\n李：すてきですね。\n田中：きれいですね。');
    await press('生成剧本'); await see('HTTP 429');
    await press('生成剧本'); await wait(async () => (await draft()).scenes[0].beats.length === 3, 'AI mapped three speakers');
    assert.deepEqual((await draft()).scenes[0].cast.map(actor => actor.displayName), ['小野', '李', '田中']);
    results.threeAiSpeakersInOneScene = true;
    assert.equal(browserErrors.length, 0, browserErrors.join('\n'));
    await writeFile(resolve(output, 'browser-results.json'), JSON.stringify(results, null, 2) + '\n');
  } else {
  await screenshot('01-入口');
  await press('粘贴示例');
  await wait(() => evaluate("document.querySelector('#source').value.includes('家族の写真')"), 'paste example');
  await press('生成剧本'); await see('HTTP 429');
  assert(await evaluate("document.querySelector('#source').value.includes('家族の写真')"));
  await press('生成剧本');
  await see('缺少图片');
  await line('スワトウ'); await press('教学效果'); await press('改用词卡');
  let project = await draft();
  const original = (await readFile('examples/workbench-dialogue.txt', 'utf8')).trim().split(/\r?\n/u).map(line => line.split('：')[1]);
  assert.deepEqual(project.scenes[0].beats.map(beat => beat.ja), original);
  assert.equal(project.scenes[0].beats.find(beat => beat.ja.startsWith('スワトウ')).teaching.effect, 'card');
  await select('小野 的声线', 'sayo');
  await line('家族の写真'); await press('对白'); await press('试听这句');
  await wait(() => evaluate('!!document.querySelector("audio")'), 'VOICEVOX preview');
  const audio = await evaluate("document.querySelector('audio').getAttribute('src')");
  await fromUi(audio, 'voice-preview.wav');
  await screenshot('02-AI草稿和声线');
  await press('保存草稿'); await see('草稿已保存');
  await render('ai-draft'); await screenshot('03-AI剧本出片');
  await press('打开样例'); await wait(async () => (await draft())?.scenes[0].cast.length === 3, 'open three-actor fixture');
  await select('小野 的站位', 'center');
  project = await draft();
  assert.equal(project.scenes[0].cast.find(actor => actor.id === 'ono').position, 'center');
  assert.equal(project.scenes[0].cast.find(actor => actor.id === 'tanaka').position, 'right');
  await line('小野さん、これ'); await press('动作与镜头');
  await evaluate(`(() => {const el=[...document.querySelectorAll('label')].find(x=>x.textContent.startsWith('AI 表演建议')).querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'李递出手帕，小野接住'); el.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await press('生成表演建议'); await see('待确认建议');
  await screenshot('04-三人表演建议');
  await press('应用建议');
  await press('保存草稿');
  await cdp('Page.reload');
  await wait(() => evaluate("[...document.querySelectorAll('select')].some(x=>x.getAttribute('aria-label')==='小野 的站位' && x.value==='center')"), 'restored draft and actor position');
  await render('three-actors'); await screenshot('05-三人成片');
  assert.equal(browserErrors.length, 0, browserErrors.join('\n'));
  results.ai = {provider: 'local contract fixture', requests, inputLines: original.length};
  results.voice = 'real VOICEVOX';
  await writeFile(resolve(output, 'browser-results.json'), JSON.stringify(results, null, 2) + '\n');
  }
} finally {
  await writeFile(resolve(output, auditOnly ? 'browser-recheck.log' : 'browser-render.log'), log);
  socket?.close();
  server.kill(); browser.kill(); model.close();
}
