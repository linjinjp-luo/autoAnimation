import {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {CastMember, Dialogue, ModernScene, Script} from '../script/schema.js';
import type {Catalog} from './ai.js';
import {atPosition, PerformanceEditor, positions, Select, TeachingEditor} from './editor.js';

type Project = Extract<Script, {schemaVersion: 2}>;
type Notice = {text: string; error?: boolean};
type Job = {state: 'running' | 'failed' | 'done'; stage: string; completed?: number; total?: number; error?: string};
const empty: Catalog = {characters: [], backgrounds: [], voices: [], props: []};
const stages: Record<string, string> = {validate: '校验剧本与素材', voice: 'VOICEVOX 配音', timeline: '编排时间轴', picture: '渲染画面', mux: '合成音视频', verify: '检查成片'};
const sessionKey = 'animation-workbench-v13';
const uid = () => crypto.randomUUID();

function savedState() {
  try { return JSON.parse(localStorage.getItem(sessionKey) ?? '{}') as {source?: string; project?: Project; job?: string; lastDone?: string}; }
  catch { return {}; }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : {method: 'POST',
    headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data as T;
}

function upgrade(script: Script): Project {
  if (script.schemaVersion === 2) return script;
  return {schemaVersion: 2, title: script.title, scenes: script.scenes.map(({cast, voiceOverrides, ...scene}) => ({
    ...scene, autoMotion: 'off', cast: (['left', 'right'] as const).map(id => ({id, displayName: cast[id], position: id,
      assetId: cast[id], voiceKey: voiceOverrides?.[id]})),
  }))};
}

function download(project: Script) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2) + '\n'], {type: 'application/json'}));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = '日语剧本.json'; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function App() {
  const [initial] = useState(savedState);
  const [source, setSource] = useState(initial.source ?? '');
  const [project, setProject] = useState<Project | undefined>(initial.project);
  const [catalog, setCatalog] = useState(empty);
  const [configured, setConfigured] = useState(false);
  const [sceneIndex, setScene] = useState(0);
  const [lineIndex, setLine] = useState(0);
  const [tab, setTab] = useState<'line' | 'teach' | 'act'>('line');
  const [notice, setNotice] = useState<Notice>();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState('');
  const [listen, setListen] = useState('');
  const [jobId, setJobId] = useState(initial.job ?? '');
  const [lastDone, setLastDone] = useState(initial.lastDone ?? '');
  const [job, setJob] = useState<Job>();
  const [instruction, setInstruction] = useState('');
  const [suggestion, setSuggestion] = useState<Dialogue['performance']>();
  const file = useRef<HTMLInputElement>(null);

  function run(label: string, task: () => Promise<void>) {
    setBusy(label); setNotice(undefined);
    void task().catch((error: unknown) => setNotice({text: error instanceof Error ? error.message : String(error), error: true}))
      .finally(() => setBusy(''));
  }

  useEffect(() => {
    let mounted = true;
    function refreshCatalog() {
      void api<{catalog: Catalog; ai: boolean}>('/api/catalog').then(data => {
        if (mounted) {setCatalog(data.catalog); setConfigured(data.ai);}
      }).catch(() => {if (mounted) setNotice({text: '素材目录无法读取，请检查本地服务连接。', error: true});});
    }
    refreshCatalog();
    window.addEventListener('focus', refreshCatalog);
    return () => {mounted = false; window.removeEventListener('focus', refreshCatalog);};
  }, []);
  useEffect(() => { localStorage.setItem(sessionKey, JSON.stringify({source, project, job: jobId, lastDone})); }, [source, project, jobId, lastDone]);
  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    let timer = 0;
    async function poll() {
      try {
        const data = await api<Job>(`/api/jobs/${jobId}`);
        if (cancelled) return;
        setJob(data);
        if (data.state === 'done') setLastDone(jobId);
        if (data.state === 'running') timer = window.setTimeout(() => void poll(), 850);
      } catch (error) { if (!cancelled) setJob({state: 'failed', stage: 'validate', error: String(error)}); }
    }
    void poll();
    return () => {cancelled = true; window.clearTimeout(timer);};
  }, [jobId]);

  const scene = project?.scenes[sceneIndex];
  const beat = scene?.beats[lineIndex];
  const line = beat?.type === 'dialogue' ? beat : undefined;
  const person = scene?.cast.find(actor => actor.id === line?.speaker);
  const template = catalog.backgrounds.find(background => background.id === scene?.background);
  const busyOrRender = !!busy || job?.state === 'running';
  const actorLabel = (id: string) => scene?.cast.find(actor => actor.id === id)?.displayName ?? id;
  const actors = scene?.cast.map(actor => ({id: actor.id, label: actor.displayName})) ?? [];
  // 草稿待办按场景列出；多场时注明场景并可点击跳转，避免误以为当前场景没选上
  const many = (project?.scenes.length ?? 0) > 1;
  const draftWarnings: {text: string; scene?: number}[] = [
    ...warnings.filter(warning => warning.includes('分场') || warning.startsWith('已跳过')).map(text => ({text})),
    ...(project?.scenes.flatMap((item, index) => [
      ...(!item.background ? ['请选择支持当前人数的背景。'] : []),
      ...item.cast.filter(actor => !actor.assetId).map(actor => actor.displayName + '：请选择角色素材。'),
      ...item.beats.flatMap(beat => beat.type === 'dialogue' && beat.teaching && beat.teaching.effect !== 'card' && !beat.teaching.prop
        ? ['「' + beat.teaching.term + '」缺少图片，请选道具或改为词卡。'] : []),
    ].map(text => ({text: (many ? `场景 ${index + 1}：` : '') + text, scene: index}))) ?? [])];
  const openProject = (next: Project) => {setProject(next); setScene(0); setLine(0); setTab('line'); setSuggestion(undefined); setWarnings([]);};
  function editScene(update: (scene: ModernScene) => ModernScene) {
    setProject(previous => previous && ({...previous, scenes: previous.scenes.map((item, index) => index === sceneIndex ? update(item) : item)}));
  }
  function replaceLine(updated: Dialogue) {
    editScene(self => ({...self, beats: self.beats.map((item, index) => index === lineIndex ? updated : item)}));
  }
  function replacePropWithCloseup(prop: string, at: number) {
    editScene(self => ({...self, props: self.props?.map(item => item.id === prop ? {...item, initialHolder: undefined} : item),
      beats: self.beats.map((item, index) => {
        if (item.type !== 'dialogue') return item;
        const current = item.performance;
        if (!current && index !== lineIndex) return item;
        return {...item, performance: {...current,
          actors: current?.actors?.filter(cue => cue.prop !== prop),
          props: current?.props?.filter(cue => cue.prop !== prop),
          camera: index === lineIndex ? [...(current?.camera ?? []).filter(cue => cue.at !== at), {type: 'prop_closeup', prop, at}] : current?.camera,
        }};
      })}));
    setNotice({text: '已添加道具特写，并清除此场该道具的持有和手部动作指令。'});
  }
  function editActor(id: string, patch: Partial<CastMember>) {
    editScene(self => {
      const original = self.cast.find(actor => actor.id === id)!;
      return {...self, cast: self.cast.map(actor => actor.id === id ? {...actor, ...patch}
        : patch.position === actor.position ? {...actor, position: original.position} : actor)};
    });
    // 选素材时，同步给其他场景里尚未选素材的同名角色
    const name = scene?.cast.find(actor => actor.id === id)?.displayName;
    if (!patch.assetId || !name || !project) return;
    const pending = project.scenes.some((item, index) => index !== sceneIndex && item.cast.some(actor => actor.displayName === name && !actor.assetId));
    if (!pending) return;
    setProject(previous => previous && ({...previous, scenes: previous.scenes.map((item, index) => index === sceneIndex ? item
      : {...item, cast: item.cast.map(actor => actor.displayName === name && !actor.assetId ? {...actor, assetId: patch.assetId!} : actor)})}));
    setNotice({text: `已把素材同步到其他场景中的「${name}」。`});
  }
  function removeActor(id: string) {
    if (!scene || scene.cast.length <= 1) return;
    const referenced = scene.beats.some(item => item.type === 'dialogue' && (item.speaker === id || item.addressees?.includes(id) ||
      item.performance?.actors?.some(action => action.actor === id) || item.performance?.camera?.some(camera => camera.type === 'closeup' && camera.actor === id) ||
      item.performance?.props?.some(cue => cue.type === 'hold' ? cue.actor === id : cue.type === 'handoff' && (cue.from === id || cue.to === id)))) ||
      scene.props?.some(prop => prop.initialHolder === id);
    if (referenced) {setNotice({text: '这个角色仍被台词或指令引用，请先重新指派。', error: true}); return;}
    editScene(self => ({...self, cast: self.cast.filter(actor => actor.id !== id)}));
  }
  function addActor() {
    if (!scene || scene.cast.length >= 3 || !catalog.characters.length) return;
    const available = catalog.characters.find(asset => !scene.cast.some(actor => actor.assetId === asset.id)) ?? catalog.characters[0];
    const position = positions.find(item => !scene.cast.some(actor => actor.position === item))!;
    editScene(self => ({...self, cast: [...self.cast, {id: uid(), displayName: available.label, assetId: available.id, position}]}));
  }

  return <>
    <header className="topbar"><div className="brand"><span className="brand-mark">日</span><span>日语动画工作台</span></div>
      <nav aria-label="剧本菜单">
        <button onClick={() => run('打开样例', async () => openProject(await api<Project>('/api/sample')))} disabled={!!busy}>打开样例</button>
        <button onClick={() => file.current?.click()} disabled={!!busy}>导入剧本</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={event => {
          const selected = event.currentTarget.files?.[0]; event.currentTarget.value = '';
          if (selected) run('导入剧本', async () => {
            const {script} = await api<{script: Script}>('/api/validate', {script: JSON.parse(await selected.text())});
            openProject(upgrade(script));
            if (script.schemaVersion === 1) setNotice({text: '旧剧本已转换为工作台格式。'});
          });
        }}/>
        <button disabled={!project} onClick={() => {localStorage.setItem(sessionKey, JSON.stringify({source, project, job: jobId, lastDone})); setNotice({text: '草稿已保存至此浏览器。'});}}>保存草稿</button>
        <button disabled={!project || !!busy} onClick={() => run('校验并导出', async () => {
          const {script} = await api<{script: Script}>('/api/validate', {script: project}); download(script);
          setNotice({text: '剧本校验通过，JSON 已导出。'});
        })}>导出 JSON</button>
        <button className="primary" disabled={!project || busyOrRender} onClick={() => run('提交渲染', async () => {
          const {id} = await api<{id: string}>('/api/jobs', {script: project});
          setJob({state: 'running', stage: 'validate'}); setJobId(id);
        })}>生成视频</button>
      </nav>
    </header>
    <main>
      <div className="page-title"><h1>{project?.title || '新建日语动画'}</h1>{project && <span>{project.scenes.length} 个场景</span>}</div>
      {(notice || busy) && <div className={`notice ${notice?.error ? 'error' : ''}`} role={notice?.error ? 'alert' : 'status'}>{busy || notice?.text}</div>}
      <div className="layout">
        <aside>
          <section className="panel source">
            <h2>AI 生成剧本</h2>
            <label htmlFor="source">日语对话</label>
            <textarea id="source" rows={8} placeholder="小野：家族の写真です。" value={source} onChange={event => setSource(event.target.value)}/>
            <div className="control-row"><button className="primary" disabled={!source.trim() || !!busy} onClick={() => run('AI 正在生成剧本', async () => {
              const result = await api<{script: Project; warnings: string[]}>('/api/ai', {text: source});
              openProject(result.script); setWarnings(result.warnings);
            })}>生成剧本</button>
              <button onClick={() => run('读取示例对话', async () => {
                const response = await fetch('/api/dialogue'); if (!response.ok) throw new Error('示例读取失败'); setSource(await response.text());
              })}>粘贴示例</button></div>
            {!configured && <small>AI 服务暂不可用，可先打开样例编辑并出片。</small>}
            {draftWarnings.length > 0 && <ul className="warnings">{draftWarnings.map((warning, i) => <li key={i}>
              {warning.scene !== undefined && many ? <button className="link" onClick={() => {setScene(warning.scene!); setLine(0); setSuggestion(undefined);}}>{warning.text}</button> : warning.text}
            </li>)}</ul>}
          </section>
          {project && <section className="panel scenes"><h2>场景</h2>
            <label>剧本标题<input value={project.title} onChange={event => setProject({...project, title: event.target.value})}/></label>
            {project.scenes.map((item, i) => <button className={i === sceneIndex ? 'selected' : ''} key={item.id} onClick={() => {setScene(i); setLine(0); setSuggestion(undefined);}}>
              <span>{item.id}</span><small>{item.cast.map(actor => actor.displayName).join(' · ')}</small></button>)}
          </section>}
          <section className="panel output" aria-label="生成状态"><h2>成片</h2>
            {!job && !lastDone && <small>生成后可在这里播放并下载。</small>}
            {job?.state === 'running' && <><div role="status">{stages[job.stage] ?? job.stage}</div><progress max={job.total || 1} value={job.total ? job.completed ?? 0 : undefined}/></>}
            {job?.state === 'failed' && <p role="alert" className="error">{stages[job.stage]}失败：{job.error}</p>}
            {lastDone && <><video controls preload="metadata" src={`/api/jobs/${lastDone}/video`}/>
              <div className="control-row"><a href={`/api/jobs/${lastDone}/video`} download="日语动画.mp4">下载 MP4</a>
                <a href={`/api/jobs/${lastDone}/timeline`} download="时间轴.json">时间轴</a><a href={`/api/jobs/${lastDone}/script`} download="出片剧本.json">出片剧本</a></div></>}
          </section>
        </aside>
        {scene ? <article className="workspace">
          <section className="panel"><div className="section-heading"><h2>场景配置</h2></div>
            <div className="scene-summary"><div className="scene-picture" style={template ? {backgroundImage: `url(${template.image})`} : undefined} aria-label="背景预览"/>
              <div className="scene-fields">
                <Select label="背景" value={scene.background} blank="请选择背景" entries={catalog.backgrounds.map(item => ({...item, disabled: item.maxCast < scene.cast.length}))}
                  onChange={background => editScene(self => ({...self, background, locationTag: undefined}))}/>
                <Select label="地点标签" value={scene.locationTag ?? ''} blank="自动" entries={template?.locationTags.map(id => ({id})) ?? []}
                  onChange={locationTag => editScene(self => ({...self, locationTag: locationTag || undefined}))}/>
                <label className="check"><input type="checkbox" checked={scene.autoMotion === 'on'} onChange={e => editScene(self => ({...self, autoMotion: e.target.checked ? 'on' : 'off'}))}/>自动待机与眨眼</label>
              </div></div>
            <div className="section-heading subheading"><h3>场内角色</h3><button onClick={addActor} disabled={scene.cast.length >= 3}>添加角色</button></div>
            <div className="cast-grid">{scene.cast.map(actor => {
              const asset = catalog.characters.find(item => item.id === actor.assetId);
              return <div className="actor" key={actor.id}>
                <div className="actor-name">{asset && <img src={asset.image} alt=""/>}<label>场内姓名<input value={actor.displayName} onChange={e => editActor(actor.id, {displayName: e.target.value})}/></label></div>
                <Select label={`${actor.displayName} 的角色素材`} value={actor.assetId} entries={catalog.characters} blank="请选择素材" onChange={assetId => editActor(actor.id, {assetId})}/>
                <div className="fields"><Select label={`${actor.displayName} 的站位`} value={actor.position} entries={atPosition} onChange={position => editActor(actor.id, {position: position as CastMember['position']})}/>
                  <Select label={`${actor.displayName} 的声线`} value={actor.voiceKey ?? ''} entries={catalog.voices} blank="跟随素材" onChange={voiceKey => editActor(actor.id, {voiceKey: voiceKey || undefined})}/></div>
                <button className="quiet" disabled={scene.cast.length < 2} onClick={() => removeActor(actor.id)}>移除角色</button>
              </div>;
            })}</div>
            <details><summary>场内道具</summary>
              {scene.props?.map((prop, index) => <div className="edit-row" key={prop.id}>
                <Select label="道具素材" value={prop.assetId} entries={catalog.props} onChange={assetId => editScene(self => ({...self, props: self.props?.map((item, i) => i === index ? {...item, assetId} : item)}))}/>
                <Select label="初始持有人" value={prop.initialHolder ?? ''} entries={actors.map(actor => ({...actor, disabled: !catalog.characters.find(item => item.id === scene.cast.find(c => c.id === actor.id)?.assetId)?.gesture}))}
                  blank="未登场" onChange={initialHolder => editScene(self => ({...self, props: self.props?.map((item, i) => i === index ? {...item, initialHolder: initialHolder || undefined} : item)}))}/>
                <button className="quiet" onClick={() => {
                  const used = scene.beats.some(item => item.type === 'dialogue' && (item.performance?.props?.some(p => p.prop === prop.id) ||
                    item.performance?.actors?.some(p => p.prop === prop.id) || item.performance?.camera?.some(p => p.type === 'prop_closeup' && p.prop === prop.id)));
                  if (used) setNotice({text: '这个道具仍被动作或镜头使用。', error: true});
                  else editScene(self => ({...self, props: self.props?.filter(item => item.id !== prop.id)}));
                }}>移除道具</button>
              </div>)}
              <button disabled={!catalog.props.length} onClick={() => editScene(self => ({...self, props: [...self.props ?? [], {id: `prop-${uid()}`, assetId: catalog.props[0].id}]}))}>添加场内道具</button>
            </details>
          </section>
          <section className="panel"><h2>台词与表演</h2><div className="beats">
            <div className="line-list" aria-label="台词列表">{scene.beats.map((item, i) => <button key={i} className={i === lineIndex ? 'selected' : ''} onClick={() => {setLine(i); setListen(''); setSuggestion(undefined);}}>
              <small>{item.type === 'dialogue' ? actorLabel(item.speaker) : item.type === 'pause' ? '停顿' : '道具插镜'}</small>
              <span>{item.type === 'dialogue' ? item.ja : `${item.durationMs} ms`}</span></button>)}</div>
            <div className="line-editor">{line ? <>
              <div className="tabs" aria-label="台词编辑选项">{([['line', '对白'], ['teach', '教学效果'], ['act', '动作与镜头']] as const).map(([id, label]) =>
                <button key={id} onClick={() => setTab(id)} className={tab === id ? 'selected' : ''}>{label}</button>)}</div>
              {tab === 'line' && <div className="editor-section">
                <div className="fields"><Select label="说话人" value={line.speaker} entries={actors} onChange={speaker => replaceLine({...line, speaker,
                  addressees: line.addressees?.filter(id => id !== speaker)})}/>
                  <Select label="交谈对象" value={line.addressees?.[0] ?? ''} entries={actors.filter(actor => actor.id !== line.speaker)} blank="未指定"
                    onChange={id => replaceLine({...line, addressees: id ? [id, ...(line.addressees ?? []).slice(1).filter(x => x !== id)] : []})}/></div>
                {line.addressees?.[0] && actors.length === 3 && <Select label="第二位交谈对象" value={line.addressees[1] ?? ''}
                  entries={actors.filter(actor => actor.id !== line.speaker && actor.id !== line.addressees?.[0])} blank="未指定"
                  onChange={id => replaceLine({...line, addressees: id ? [line.addressees![0], id] : [line.addressees![0]]})}/>}
                <label>日语原文<textarea rows={3} value={line.ja} onChange={event => replaceLine({...line, ja: event.target.value})}/></label>
                <label>中文字幕<textarea rows={2} value={line.zh} onChange={event => replaceLine({...line, zh: event.target.value})}/></label>
                <label>日语读音覆盖<input value={line.spokenJa ?? ''} onChange={event => replaceLine({...line, spokenJa: event.target.value || undefined})}/></label>
                <div className="control-row"><button disabled={!!busy} onClick={() => run('合成试听', async () => {
                  const voice = person?.voiceKey ?? catalog.characters.find(actor => actor.id === person?.assetId)?.voice;
                  if (!voice) throw new Error('请先选择角色或声线');
                  setListen((await api<{url: string}>('/api/preview', {voice, text: line.spokenJa ?? line.ja})).url);
                })}>试听这句</button>{listen && <audio controls autoPlay src={listen}/>}</div>
              </div>}
              {tab === 'teach' && <>
                <TeachingEditor line={line} catalog={catalog} onChange={replaceLine}/>
                {line.teaching && <Select label="将教学项移到台词" value="" blank="选择同场其他台词" entries={scene.beats.flatMap((item, i) =>
                  item.type === 'dialogue' && !item.teaching && i !== lineIndex ? [{id: String(i), label: item.ja}] : [])}
                  onChange={target => {
                    if (!target) return;
                    editScene(self => ({...self, beats: self.beats.map((item, i) => item.type !== 'dialogue' ? item
                      : i === lineIndex ? {...item, teaching: undefined} : i === Number(target) ? {...item, teaching: line.teaching} : item)}));
                    setLine(Number(target));
                  }}/>}
              </>}
              {tab === 'act' && <>
                <PerformanceEditor line={line} scene={scene} catalog={catalog} onChange={replaceLine} onPropCloseup={replacePropWithCloseup}/>
                <div className="editor-section"><label>AI 表演建议<input placeholder="李递出手帕，小野接住" value={instruction} onChange={e => setInstruction(e.target.value)}/></label>
                  <button disabled={!instruction.trim() || !!busy} onClick={() => run('AI 正在生成表演建议', async () => {
                    const result = await api<{performance: Dialogue['performance']}>('/api/suggest', {script: project, scene: sceneIndex, beat: lineIndex, instruction});
                    setSuggestion(result.performance);
                  })}>生成表演建议</button>
                  {suggestion && <div className="suggestion"><h3>待确认建议</h3>
                    <ul>{suggestion.actors?.map((a, i) => <li key={`a${i}`}>{actorLabel(a.actor)} · {[a.action, a.pose, a.expression].filter(Boolean).join(' / ')} · {a.start * 100}%～{a.end * 100}%</li>)}
                      {suggestion.props?.map((p, i) => <li key={`p${i}`}>{p.type} · {p.prop} · {p.at * 100}%{p.type === 'handoff' && ` · ${actorLabel(p.from)} → ${actorLabel(p.to)}`}</li>)}
                      {suggestion.camera?.map((c, i) => <li key={`c${i}`}>{c.type} · {c.at * 100}%</li>)}
                      {suggestion.effects?.map((e, i) => <li key={`e${i}`}>{actorLabel(e.actor)} · 特效 {e.type}{e.prop ? ` · ${e.prop}` : ''} · {e.start * 100}%～{e.end * 100}%</li>)}</ul>
                    <div className="control-row"><button onClick={() => {replaceLine({...line, performance: suggestion}); setSuggestion(undefined);}}>应用建议</button>
                      <button onClick={() => setSuggestion(undefined)}>舍弃建议</button></div>
                  </div>}
                </div>
              </>}
            </> : beat && beat.type !== 'dialogue' && <div className="editor-section"><label>时长（毫秒）<input type="number" value={beat.durationMs} onChange={e => {
              const durationMs = Number(e.target.value); editScene(self => ({...self, beats: self.beats.map((item, i) => i === lineIndex ? {...beat, durationMs} : item)}));
            }}/></label></div>}</div>
          </div></section>
        </article> : <section className="panel welcome"><img src="/api/art?name=reception.png" alt="会客室样例"/>
          <div><h2>从一段对话开始</h2><p>粘贴带说话人标签的日语，或打开会客样例。确认角色、声音和表演后生成视频。</p>
            <button onClick={() => run('打开样例', async () => openProject(await api<Project>('/api/sample')))}>打开会客样例</button></div></section>}
      </div>
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App/>);
