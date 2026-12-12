import type {ActorAction, CastMember, Dialogue, EffectCue, ModernScene} from '../script/schema.js';
import type {Catalog} from './ai.js';

type Choice = {id: string; label?: string; disabled?: boolean};
export function Select({label, value, entries, onChange, blank}: {
  label: string; value: string; entries: Choice[]; onChange: (value: string) => void; blank?: string;
}) {
  return <label>{label}<select aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
    {blank !== undefined && <option value="">{blank}</option>}
    {entries.map(item => <option key={item.id} value={item.id} disabled={item.disabled}>{item.label ?? item.id}</option>)}
  </select></label>;
}

export const positions: CastMember['position'][] = ['left', 'center', 'right'];
export const atPosition = [{id: 'left', label: '左侧'}, {id: 'center', label: '中间'}, {id: 'right', label: '右侧'}];
const actions = [{id: 'idle', label: '静止'}, {id: 'nod', label: '点头'}, {id: 'shake_head', label: '摇头'},
  {id: 'show_prop', label: '展示道具'}, {id: 'reach', label: '伸手递出'}, {id: 'receive', label: '伸手接住'},
  {id: 'bow', label: '鞠躬'}, {id: 'jump', label: '跳起'}, {id: 'lean', label: '前倾'}, {id: 'enter', label: '入场'}, {id: 'exit', label: '退场'}];
const poseChoices = [{id: 'wave', label: '挥手'}, {id: 'cheer', label: '举手欢呼'}, {id: 'forehead', label: '扶额'}, {id: 'think', label: '托腮'}];
const effectChoices = [{id: 'sweat', label: '汗滴'}, {id: 'exclaim', label: '！'}, {id: 'question', label: '？'}, {id: 'sparkle', label: '闪光'},
  {id: 'anger', label: '生气符号'}, {id: 'heart', label: '爱心'}, {id: 'thought', label: '想法气泡'}];
const expressions = [{id: 'neutral', label: '常态'}, {id: 'smile', label: '微笑'}, {id: 'surprised', label: '惊喜'}];
const goals = [{id: 'card', label: '词卡'}, {id: 'prop_closeup', label: '道具特写'}, {id: 'action_demo', label: '动作示意'}, {id: 'size_compare', label: '大小对比'}];
const wordKinds = [{id: 'noun', label: '名词'}, {id: 'verb', label: '动词'}, {id: 'adjective', label: '形容词'}];
const gestures = new Set(['show_prop', 'reach', 'receive']);
const changeAt = <T,>(items: T[], index: number, patch: Partial<T>) => items.map((item, i) => i === index ? {...item, ...patch} : item);

function Time({label, value, end, onChange}: {label: string; value: number; end?: boolean; onChange: (value: number) => void}) {
  return <label>{label} (%)<input aria-label={label} type="number" min="0" max={end ? 100 : 99}
    value={Math.round(100 * value)} onChange={event => onChange(event.target.valueAsNumber / 100 || 0)}/></label>;
}

export function TeachingEditor({line, catalog, onChange}: {line: Dialogue; catalog: Catalog; onChange: (line: Dialogue) => void}) {
  const word = line.teaching;
  const base = word ?? {term: '', reading: '', zh: '', pos: 'noun' as const, trigger: 'line_end' as const, durationMs: 1400};
  const set = (teaching: Dialogue['teaching']) => onChange({...line, teaching});
  return <div className="editor-section">
    <Select label="教学效果" entries={goals} blank="无效果" value={word?.effect ?? ''} onChange={effect =>
      set(!effect ? undefined : effect === 'card' ? {term: base.term, reading: base.reading, zh: base.zh, pos: base.pos,
        trigger: base.trigger, durationMs: base.durationMs, effect} : {...base, effect: effect as 'prop_closeup', prop: word?.prop ?? ''})}/>
    {word && <>
      <div className="fields three">
        <label>词汇<input value={word.term} onChange={e => set({...word, term: e.target.value})}/></label>
        <label>假名<input value={word.reading} onChange={e => set({...word, reading: e.target.value})}/></label>
        <label>中文释义<input value={word.zh} onChange={e => set({...word, zh: e.target.value})}/></label>
      </div>
      <div className="fields three">
        <Select label="词类" value={word.pos} entries={wordKinds} onChange={pos => set({...word, pos: pos as typeof word.pos})}/>
        <Select label="教学触发" value={word.trigger} entries={[{id: 'line_start', label: '台词开头'}, {id: 'line_end', label: '台词结束'}]}
          onChange={trigger => set({...word, trigger: trigger as typeof word.trigger})}/>
        <label>时长（毫秒）<input type="number" min={200} max={5000} value={word.durationMs} onChange={e => set({...word, durationMs: Number(e.target.value)})}/></label>
      </div>
      {word.effect !== 'card' && <div className="fields"><Select label="教学道具" value={word.prop} entries={catalog.props} blank="请选择图片"
        onChange={prop => set({...word, prop})}/><button type="button" onClick={() => { const {prop, ...rest} = word; set({...rest, effect: 'card'}); }}>改用词卡</button></div>}
    </>}
  </div>;
}

export function PerformanceEditor({line, scene, catalog, onChange, onPropCloseup}: {
  line: Dialogue; scene: ModernScene; catalog: Catalog; onChange: (line: Dialogue) => void;
  onPropCloseup: (prop: string, at: number) => void;
}) {
  const performance = line.performance ?? {};
  const movement = performance.actors ?? [];
  const propChanges = performance.props ?? [];
  const cameras = performance.camera ?? [];
  const effects = performance.effects ?? [];
  const setEffect = (i: number, patch: Partial<EffectCue>) => set({effects: changeAt(effects, i, patch)});
  const actors = scene.cast.map(actor => ({id: actor.id, label: actor.displayName}));
  const props = (scene.props ?? []).map(item => ({id: item.id, label: `${item.assetId} · ${item.id}`}));
  const supports = (id: string) => catalog.characters.find(item => item.id === scene.cast.find(actor => actor.id === id)?.assetId);
  const set = (patch: Partial<NonNullable<Dialogue['performance']>>) => onChange({...line, performance: {...performance, ...patch}});
  const setActor = (i: number, patch: Partial<ActorAction>) => set({actors: changeAt(movement, i, patch)});

  return <div className="editor-section">
    <h3>角色动作</h3>
    {movement.map((item, index) => <div className="edit-row" key={index}>
      <Select label="动作角色" value={item.actor} entries={actors} onChange={actor => setActor(index, {actor, action: gestures.has(item.action ?? '') && !supports(actor)?.gesture ? 'idle' : item.action,
        expression: item.expression && supports(actor)?.expressions.includes(item.expression) ? item.expression : undefined,
        pose: item.pose && supports(actor)?.poses.includes(item.pose) ? item.pose : undefined})}/>
      <Select label="动作" value={item.action ?? ''} blank="无动作" entries={actions.map(action => ({...action, disabled: gestures.has(action.id) && !supports(item.actor)?.gesture}))}
        onChange={action => setActor(index, {action: (action || undefined) as ActorAction['action']})}/>
      <Select label="表情" value={item.expression ?? ''} blank="沿用台词" entries={expressions.filter(e => supports(item.actor)?.expressions.includes(e.id))}
        onChange={expression => setActor(index, {expression: (expression || undefined) as ActorAction['expression']})}/>
      <Select label="姿势" value={item.pose ?? ''} blank="无姿势" entries={poseChoices.filter(p => supports(item.actor)?.poses.includes(p.id))}
        onChange={pose => setActor(index, {pose: (pose || undefined) as ActorAction['pose']})}/>
      <Time label="开始" value={item.start} onChange={start => setActor(index, {start})}/>
      <Time label="结束" end value={item.end} onChange={end => setActor(index, {end})}/>
      {gestures.has(item.action ?? '') && <Select label="动作道具" value={item.prop ?? ''} entries={props} blank="请选择" onChange={prop => setActor(index, {prop})}/>}
      <button className="quiet" onClick={() => set({actors: movement.filter((_, i) => i !== index)})}>删除动作</button>
      {!supports(item.actor)?.gesture && <small>这个素材支持整图动作，手部动作可改用道具特写。</small>}
      {item.prop && gestures.has(item.action ?? '') && !supports(item.actor)?.gesture &&
        <button onClick={() => onPropCloseup(item.prop!, item.start)}>动作改用道具特写</button>}
    </div>)}
    <button onClick={() => set({actors: [...movement, {actor: line.speaker, action: 'nod', start: 0, end: .45}]})}>添加动作</button>

    <h3>特效</h3>
    {effects.map((item, index) => <div className="edit-row" key={index}>
      <Select label="特效角色" value={item.actor} entries={actors} onChange={actor => setEffect(index, {actor})}/>
      <Select label="特效" value={item.type} entries={effectChoices} onChange={type => setEffect(index, {type: type as EffectCue['type'],
        prop: type === 'thought' ? item.prop ?? catalog.props[0]?.id : undefined})}/>
      {item.type === 'thought' && <Select label="气泡图片" value={item.prop ?? ''} entries={catalog.props} blank="请选择" onChange={prop => setEffect(index, {prop})}/>}
      <Time label="特效开始" value={item.start} onChange={start => setEffect(index, {start})}/>
      <Time label="特效结束" end value={item.end} onChange={end => setEffect(index, {end})}/>
      <button className="quiet" onClick={() => set({effects: effects.filter((_, i) => i !== index)})}>删除特效</button>
    </div>)}
    <button onClick={() => set({effects: [...effects, {type: 'exclaim', actor: line.speaker, start: 0, end: .5}]})}>添加特效</button>

    <h3>镜头</h3>
    {cameras.map((camera, index) => <div className="edit-row" key={index}>
      <Select label="镜头类型" value={camera.type} entries={[{id: 'group', label: '全员中景'}, {id: 'closeup', label: '人物近景'}, {id: 'prop_closeup', label: '道具特写'}]}
        onChange={type => set({camera: cameras.map((item, i) => i !== index ? item : type === 'closeup' ? {at: camera.at, type, actor: line.speaker}
          : type === 'prop_closeup' ? {at: camera.at, type, prop: props[0]?.id ?? ''} : {at: camera.at, type: 'group'})})}/>
      <Time label="镜头起点" value={camera.at} onChange={at => set({camera: changeAt(cameras, index, {at})})}/>
      {camera.type === 'closeup' && <Select label="镜头角色" value={camera.actor} entries={actors} onChange={actor => set({camera: changeAt(cameras, index, {actor})})}/>}
      {camera.type === 'prop_closeup' && <Select label="镜头道具" value={camera.prop} entries={props} blank="请选择" onChange={prop => set({camera: changeAt(cameras, index, {prop})})}/>}
      <button className="quiet" onClick={() => set({camera: cameras.filter((_, i) => i !== index)})}>删除镜头</button>
    </div>)}
    <button onClick={() => set({camera: [...cameras, {type: 'group', at: 0}]})}>添加镜头</button>

    <h3>道具</h3>
    {propChanges.map((cue, index) => <div className="edit-row" key={index}>
      <Select label="道具指令" value={cue.type} entries={[{id: 'hold', label: '拿出'}, {id: 'handoff', label: '交接'}, {id: 'stow', label: '收起'}]}
        onChange={type => set({props: propChanges.map((item, i) => i !== index ? item : type === 'hold' ? {type, prop: cue.prop, at: cue.at, actor: line.speaker}
          : type === 'handoff' ? {type, prop: cue.prop, at: cue.at, from: line.speaker, to: actors.find(a => a.id !== line.speaker)?.id ?? ''}
          : {type: 'stow', prop: cue.prop, at: cue.at})})}/>
      <Select label="场内道具" entries={props} value={cue.prop} onChange={prop => set({props: changeAt(propChanges, index, {prop})})}/>
      <Time label="道具时机" value={cue.at} onChange={at => set({props: changeAt(propChanges, index, {at})})}/>
      {cue.type === 'hold' && <Select label="持有人" value={cue.actor} entries={actors} onChange={actor => set({props: changeAt(propChanges, index, {actor})})}/>}
      {cue.type === 'handoff' && <>
        <Select label="发出角色" value={cue.from} entries={actors} onChange={from => set({props: changeAt(propChanges, index, {from})})}/>
        <Select label="接收角色" value={cue.to} entries={actors} onChange={to => set({props: changeAt(propChanges, index, {to})})}/>
      </>}
      <button className="quiet" onClick={() => set({props: propChanges.filter((_, i) => i !== index)})}>删除道具指令</button>
      {((cue.type === 'handoff' && (!supports(cue.from)?.gesture || !supports(cue.to)?.gesture)) ||
        (cue.type === 'hold' && !supports(cue.actor)?.gesture)) &&
        <button onClick={() => onPropCloseup(cue.prop, cue.at)}>改用道具特写</button>}
    </div>)}
    <button disabled={!props.length} onClick={() => set({props: [...propChanges, {type: 'hold', prop: props[0].id, actor: line.speaker, at: 0}]})}>添加道具指令</button>
  </div>;
}
