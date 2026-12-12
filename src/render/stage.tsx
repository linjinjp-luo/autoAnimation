import {Img, staticFile} from 'remotion';
import type {CSSProperties} from 'react';
import type {Manifest} from '../assets/index.js';
import type {CastMember, Expression} from '../script/schema.js';
import type {Event, FramePerformance, Timeline} from '../timeline/index.js';
import {Effect} from './effects.js';

type Scene = Timeline['scenes'][number];
type Point = {x: number; y: number};
type ActorCue = FramePerformance['actors'][number];
const xByPosition = {left: 383, center: 960, right: 1537};
const full: CSSProperties = {position: 'absolute', inset: 0, width: '100%', height: '100%'};
const at = (p: Point, width: number, height: number): CSSProperties => ({position: 'absolute', width, height, left: p.x - width / 2, top: p.y - height / 2});
const mix = (a: Point, b: Point, t: number): Point => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});
const smooth = (t: number) => t * t * (3 - 2 * t);
/** 动作曲线：前后各 25% 渐入渐出，中间保持。 */
const hold = (t: number) => smooth(Math.max(0, Math.min(1, t / .25, (1 - t) / .25)));
const ACTOR_TOP = 248;

/** 场内所有入场/退场指令，用来判断某一帧角色是否在画面上。 */
function presenceCues(scene: Scene) {
  return scene.events.flatMap(event => event.type === 'dialogue' ? event.performance?.actors ?? [] : [])
    .filter(cue => cue.action === 'enter' || cue.action === 'exit').sort((a, b) => a.startFrame - b.startFrame);
}

export function Stage({scene, event, assets, frame}: {scene: Scene; event: Event; assets: Manifest; frame: number}) {
  if (!scene.actors) return null;
  const cast = scene.actors;
  const background = assets.backgrounds[scene.background];
  const performance = event.type === 'dialogue' ? event.performance : undefined;
  const camera = performance?.camera.findLast(cue => cue.frame <= frame);
  if (camera?.type === 'prop_closeup') {
    const prop = scene.props!.find(item => item.id === camera.prop)!;
    return <div style={{...full, background: '#f2e6ce'}}><Img src={staticFile(assets.props[prop.assetId].image)}
      style={{...at({x: 960, y: 498}, 1100, 750), objectFit: 'contain'}}/></div>;
  }
  const focus = camera?.type === 'closeup' ? camera.actor : !camera && 'focus' in event ? event.focus : undefined;
  const center = (actor: CastMember) => cast.length === 1 ? 960 : xByPosition[actor.position];
  const actorById = new Map(cast.map(actor => [actor.id, actor]));
  const active = performance?.actors.filter(cue => cue.startFrame <= frame && frame < cue.endFrame) ?? [];
  const entries = presenceCues(scene);
  const onStage = (actor: CastMember) => {
    const cues = entries.filter(cue => cue.actor === actor.id);
    const latest = cues.findLast(cue => cue.startFrame <= frame);
    if (!latest) return cues[0]?.action !== 'enter';
    return latest.action === 'enter' || frame < latest.endFrame;
  };
  const visible = (focus ? cast.filter(actor => actor.id === focus) : cast).filter(onStage);

  /** 朝向：左侧和中间的角色面向右边，右侧角色面向左边；中间的角色面向正在说话的人。 */
  const facing = (actor: CastMember) => {
    if (actor.position === 'right') return -1;
    if (actor.position === 'left') return 1;
    const speaker = event.type === 'dialogue' && event.speaker !== actor.id ? actorById.get(event.speaker) : undefined;
    return speaker?.position === 'left' ? -1 : 1;
  };

  const pose = (actor: CastMember) => {
    const explicit = active.filter(item => item.actor === actor.id);
    const speaking = event.type === 'dialogue' && event.speaker === actor.id;
    const move = explicit.find(item => item.action);
    const stance = explicit.find(item => item.pose);
    const expression: Expression = explicit.find(item => item.expression)?.expression ?? (speaking ? event.expression : 'neutral');
    const action = move?.action ?? (speaking ? event.action : 'idle');
    const time = frame - scene.startFrame;
    const index = cast.indexOf(actor);
    const auto = scene.autoMotion && !explicit.length && action === 'idle';
    const blink = auto && expression === 'neutral' && (time + index * 23 + 23) % 83 >= 79;
    const hover = auto ? Math.sin((time + index * 17) / 22) * 4 : 0;
    const offset = frame - (move?.startFrame ?? event.startFrame);
    const length = move ? move.endFrame - move.startFrame : Math.min(14, event.endFrame - event.startFrame);
    const progress = Math.min(1, offset / Math.max(1, length - 1));
    const wave = Math.sin(Math.PI * progress);
    const dir = facing(actor);
    let angle = action === 'nod' ? 9 * wave ** 2 : action === 'shake_head' ? 8 * Math.sin(4 * Math.PI * progress) * wave : 0;
    let drop = action === 'nod' ? 14 * wave ** 2 : 0;
    // 整个身体的位移和倾斜（鞠躬、跳起、前倾、入场、退场）
    let dx = 0, dy = 0, tilt = 0;
    const offstage = actor.position === 'left' || (actor.position === 'center' && dir === 1) ? -(center(actor) + 320) : 1920 - center(actor) + 320;
    if (action === 'bow') {
      const w = hold(progress);
      tilt = dir * 13 * w; angle += dir * 10 * w; drop += 10 * w; dy = 12 * w;
    } else if (action === 'jump') {
      const air = Math.max(0, Math.sin(Math.PI * Math.min(1, progress / .7)));
      dy = -80 * air + (progress > .7 ? 8 * Math.sin(Math.PI * (progress - .7) / .3) : 0);
    } else if (action === 'lean') {
      const w = hold(progress);
      dx = dir * 42 * w; tilt = dir * 6 * w;
    } else if (action === 'enter' || action === 'exit') {
      const t = smooth(progress);
      dx = offstage * (action === 'enter' ? 1 - t : t);
      dy = -Math.abs(Math.sin(progress * Math.PI * 5)) * 22 * (progress < 1 ? 1 : 0);
    }
    // 说话时随口型轻微弹动，看起来像在用身体说话
    if (scene.autoMotion && speaking && !move && event.type === 'dialogue') {
      const mouth = event.mouthFrames[frame - event.startFrame];
      drop -= mouth === 'open' ? 5 : mouth === 'small' ? 2.5 : 0;
    }
    return {speaking, expression, blink, hover, angle, drop, dx, dy, tilt, dir, stance};
  };
  const poses = new Map(cast.map(actor => [actor.id, pose(actor)]));

  const hands = new Map<string, Point>();
  const shoulders = new Map<string, Point>();
  const states = new Map<string, {owner?: string; position?: Point}>();
  for (const actor of cast) {
    const x = center(actor) + poses.get(actor.id)!.dx;
    const y = poses.get(actor.id)!.dy;
    const dir = actor.position === 'right' ? -1 : 1;
    shoulders.set(actor.id, {x: x + dir * 103, y: 601 + y});
    hands.set(actor.id, {x: x + dir * 122, y: 779 + y});
  }
  for (const prop of scene.props ?? []) {
    const changes = scene.propChanges?.filter(cue => cue.prop === prop.id) ?? [];
    const transition = changes.find(cue => cue.type === 'handoff' && cue.transition &&
      cue.transition.startFrame <= frame && frame < cue.transition.endFrame);
    const latest = changes.findLast(cue => cue.frame <= frame);
    const owner = !latest ? prop.initialHolder : latest.type === 'stow' ? undefined : latest.type === 'hold' ? latest.actor : latest.to;
    if (transition?.type === 'handoff') {
      const {startFrame, endFrame} = transition.transition!;
      const midpoint = {x: (center(actorById.get(transition.from)!) + center(actorById.get(transition.to)!)) / 2, y: 706};
      const before = frame <= transition.frame;
      const progress = before ? (frame - startFrame) / (transition.frame - startFrame)
        : (frame - transition.frame) / (endFrame - 1 - transition.frame);
      const from = hands.get(transition.from)!;
      const to = hands.get(transition.to)!;
      const reach = before ? mix(from, midpoint, smooth(progress)) : mix(midpoint, from, smooth(progress));
      const receive = before ? mix(to, midpoint, smooth(progress)) : mix(midpoint, to, smooth(progress));
      hands.set(transition.from, reach);
      hands.set(transition.to, receive);
      states.set(prop.id, {owner, position: before ? reach : receive});
    } else {
      const display = active.find(cue => cue.action === 'show_prop' && cue.prop === prop.id && cue.actor === owner);
      if (display && owner) {
        const hand = hands.get(owner)!;
        const weight = Math.sin(Math.PI * (frame - display.startFrame) / Math.max(1, display.endFrame - display.startFrame - 1));
        hands.set(owner, {...hand, y: hand.y - weight * 158});
      }
      states.set(prop.id, {owner, position: owner ? hands.get(owner) : undefined});
    }
  }

  const focusX = focus ? center(actorById.get(focus)!) : 960;
  const bodyLayer = (art: Extract<Manifest['characters'][string], {body: string}>, stance?: ActorCue) => {
    const layers = stance?.pose ? art.poses?.[stance.pose] : undefined;
    if (!layers || !stance) return {body: art.body, front: undefined, pop: 1};
    const age = frame - stance.startFrame;
    const pop = age < 5 ? .95 + .05 * smooth(age / 5) : 1;
    return {body: layers.body[Math.floor(age / 7) % layers.body.length], front: layers.front, pop};
  };

  return <>
    <Img src={staticFile(background.base)} style={{...full, objectFit: 'cover', ...(focus ? {filter: 'blur(5px) brightness(.9)'} : {})}}/>
    <div style={{...full, transform: focus ? `translate(${960 - focusX}px, -50px) scale(1.32)` : undefined,
      transformOrigin: `${focusX}px 480px`}}>
      {visible.map(actor => {
        const art = assets.characters[actor.assetId];
        const {speaking, expression, blink, hover, angle, drop, dx, dy, tilt, stance} = poses.get(actor.id)!;
        const width = 480;
        const placement: CSSProperties = {position: 'absolute', width, height: 656, top: ACTOR_TOP + hover,
          left: center(actor) - width / 2, transformOrigin: '50% 88%', transform: `translate(${dx}px, ${dy}px) rotate(${tilt}deg)`};
        if ('image' in art) return <Img key={actor.id} src={staticFile(art.image)} style={{...placement,
          objectFit: 'contain', transform: `translate(${dx}px, ${dy + drop}px) rotate(${tilt + angle}deg)`}}/>;
        const head = (blink && art.blink) || art.expressions[expression] || art.expressions.neutral;
        const {body, front, pop} = bodyLayer(art, stance);
        return <div key={actor.id} style={placement}>
          <Img src={staticFile(body)} style={{...full, transformOrigin: '50% 100%', transform: `scale(${2 - pop}, ${pop})`}}/>
          <div style={{...full, transformOrigin: `${art.headPivot.x / art.width * 100}% ${art.headPivot.y / art.height * 100}%`,
            transform: `translateY(${drop}px) rotate(${angle}deg)`}}>
            <Img src={staticFile(head)} style={full}/>
            <Img src={staticFile(art.mouths[speaking && event.type === 'dialogue' ? event.mouthFrames[frame - event.startFrame] : 'closed'])} style={full}/>
            {front && <Img src={staticFile(front)} style={full}/>}
          </div>
        </div>;
      })}
      {!focus && background.foreground && <Img src={staticFile(background.foreground)} style={full}/>}
      <svg viewBox="0 0 1920 1080" style={full}>
        {visible.map(actor => {
          const art = assets.characters[actor.assetId];
          if (!('gesture' in art) || !art.gesture ||
              ![...states.values()].some(state => state.owner === actor.id) &&
              !active.some(cue => cue.actor === actor.id && ['reach', 'receive', 'show_prop'].includes(cue.action ?? ''))) return null;
          const start = shoulders.get(actor.id)!;
          const end = hands.get(actor.id)!;
          return <g key={actor.id}>
            <path d={`M${start.x},${start.y} Q${start.x},${end.y + 22} ${end.x},${end.y}`} fill="none" stroke="#233333" strokeWidth="56" strokeLinecap="round"/>
            <path d={`M${start.x},${start.y} Q${start.x},${end.y + 22} ${end.x},${end.y}`} fill="none" stroke={art.gesture.sleeve} strokeWidth="47" strokeLinecap="round"/>
            <ellipse cx={end.x} cy={end.y} rx="22" ry="18" fill={art.gesture.skin} stroke="#583c35" strokeWidth="2"/>
          </g>;
        })}
      </svg>
      {scene.props?.map(prop => {
        const state = states.get(prop.id);
        if (!state?.position || focus && state.owner !== focus) return null;
        return <Img key={prop.id} src={staticFile(assets.props[prop.assetId].image)} style={{...at({x: state.position.x, y: state.position.y + 34}, 158, 122), objectFit: 'contain'}}/>;
      })}
      {visible.flatMap(actor => (performance?.effects ?? []).filter(cue => cue.actor === actor.id && cue.startFrame <= frame && frame < cue.endFrame)
        .map((cue, i) => {
          const {dx, dy, hover, drop, dir} = poses.get(actor.id)!;
          const art = assets.characters[actor.assetId];
          // 头部中心约在颈部支点上方 170 像素（角色画布坐标）
          const headY = 'headPivot' in art ? (art.headPivot.y - 170) * 656 / art.height : 192;
          const head = {x: center(actor) + dx, y: ACTOR_TOP + hover + dy + drop + headY};
          return <Effect key={`${actor.id}-${i}`} cue={cue} frame={frame} head={head} dir={dir} assets={assets}/>;
        }))}
    </div>
  </>;
}
