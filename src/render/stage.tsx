import {Img, staticFile} from 'remotion';
import type {CSSProperties} from 'react';
import type {Manifest} from '../assets/index.js';
import type {CastMember, Expression} from '../script/schema.js';
import type {Event, Timeline} from '../timeline/index.js';

type Scene = Timeline['scenes'][number];
type Point = {x: number; y: number};
const xByPosition = {left: 383, center: 960, right: 1537};
const full: CSSProperties = {position: 'absolute', inset: 0, width: '100%', height: '100%'};
const at = (p: Point, width: number, height: number): CSSProperties => ({position: 'absolute', width, height, left: p.x - width / 2, top: p.y - height / 2});
const mix = (a: Point, b: Point, t: number): Point => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});
const smooth = (t: number) => t * t * (3 - 2 * t);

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
  const visible = focus ? cast.filter(actor => actor.id === focus) : cast;
  const center = (actor: CastMember) => cast.length === 1 ? 960 : xByPosition[actor.position];
  const actorById = new Map(cast.map(actor => [actor.id, actor]));
  const active = performance?.actors.filter(cue => cue.startFrame <= frame && frame < cue.endFrame) ?? [];
  const hands = new Map<string, Point>();
  const shoulders = new Map<string, Point>();
  const states = new Map<string, {owner?: string; position?: Point}>();

  for (const actor of cast) {
    const x = center(actor);
    const dir = actor.position === 'right' ? -1 : 1;
    shoulders.set(actor.id, {x: x + dir * 103, y: 601});
    hands.set(actor.id, {x: x + dir * 122, y: 779});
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
  const pose = (actor: CastMember) => {
    const explicit = active.filter(item => item.actor === actor.id);
    const speaking = event.type === 'dialogue' && event.speaker === actor.id;
    const move = explicit.find(item => item.action);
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
    const angle = action === 'nod' ? 9 * wave ** 2 : action === 'shake_head' ? 8 * Math.sin(4 * Math.PI * progress) * wave : 0;
    const drop = action === 'nod' ? 14 * wave ** 2 : 0;
    return {speaking, expression, blink, hover, angle, drop};
  };

  return <>
    <Img src={staticFile(background.base)} style={{...full, objectFit: 'cover', ...(focus ? {filter: 'blur(5px) brightness(.9)'} : {})}}/>
    <div style={{...full, transform: focus ? `translate(${960 - focusX}px, -50px) scale(1.32)` : undefined,
      transformOrigin: `${focusX}px 480px`}}>
      {visible.map(actor => {
        const art = assets.characters[actor.assetId];
        const {speaking, expression, blink, hover, angle, drop} = pose(actor);
        const width = 480;
        const placement: CSSProperties = {position: 'absolute', width, height: 656, top: 248 + hover,
          left: center(actor) - width / 2};
        if ('image' in art) return <Img key={actor.id} src={staticFile(art.image)} style={{...placement,
          objectFit: 'contain', transformOrigin: 'center 70%', transform: `translateY(${drop}px) rotate(${angle}deg)`}}/>;
        const head = (blink && art.blink) || art.expressions[expression] || art.expressions.neutral;
        return <div key={actor.id} style={placement}>
          <Img src={staticFile(art.body)} style={full}/>
          <div style={{...full, transformOrigin: `${art.headPivot.x / art.width * 100}% ${art.headPivot.y / art.height * 100}%`,
            transform: `translateY(${drop}px) rotate(${angle}deg)`}}>
            <Img src={staticFile(head)} style={full}/>
            <Img src={staticFile(art.mouths[speaking && event.type === 'dialogue' ? event.mouthFrames[frame - event.startFrame] : 'closed'])} style={full}/>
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
    </div>
  </>;
}
