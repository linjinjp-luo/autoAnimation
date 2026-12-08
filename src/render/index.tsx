import {AbsoluteFill, Composition, Img, registerRoot, staticFile, useCurrentFrame} from 'remotion';
import type {CSSProperties} from 'react';
import type {Manifest} from '../assets/index.js';
import type {Side} from '../script/schema.js';
import type {Event, TeachingEvent, Timeline} from '../timeline/index.js';
import {FPS, HEIGHT, WIDTH} from '../timeline/format.js';
import {Stage} from './stage.js';

export type RenderProps = {
  timeline: Timeline; assets: Manifest; captions: Record<string, string>; teachingLabels: Record<string, string>;
};
type CharacterAsset = Manifest['characters'][string];

const imageFill: CSSProperties = {position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover'};
const draw = (image: string, style: CSSProperties = imageFill) => <Img src={staticFile(image)} style={style}/>;

function findAt<T extends {endFrame: number}>(items: T[], frame: number): T {
  let left = 0;
  let right = items.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (items[middle].endFrame <= frame) left = middle + 1;
    else right = middle;
  }
  return items[left];
}

function Character({asset, side, event, close, hasForeground, frame}: {
  asset: CharacterAsset; side: Side; event: Event; close: boolean; hasForeground: boolean; frame: number;
}) {
  const speaking = event.type === 'dialogue' && event.speaker === side;
  const expression = speaking ? event.expression : 'neutral';
  const offset = frame - event.startFrame;
  const mouth = speaking ? event.mouthFrames[offset] : 'closed';
  const action = speaking ? event.action : 'idle';
  const motionDuration = Math.min(Math.floor(FPS * .45), event.endFrame - event.startFrame);
  const progress = motionDuration > 2 ? Math.min(offset / (motionDuration - 1), 1) : 1;
  const weight = Math.sin(Math.PI * progress);
  const angle = action === 'nod' ? 9 * weight ** 2 : action === 'shake_head' ? 8 * Math.sin(4 * Math.PI * progress) * weight : 0;
  const drop = action === 'nod' ? 15 * weight ** 2 : 0;
  const x = close ? WIDTH / 2 : side === 'left' ? 584 : 1322;
  if ('image' in asset) {
    const width = close ? 860 : 520;
    return draw(asset.image, {
      position: 'absolute', left: x - width / 2, width,
      bottom: close ? 218 : hasForeground ? 380 : 138, height: close ? 738 : 576,
      objectFit: 'contain', objectPosition: 'center bottom',
      transformOrigin: 'center 75%', transform: `translateY(${drop}px) rotate(${angle}deg)`,
    });
  }
  const scale = (close ? 1500 : 790) / asset.height;
  const head = asset.expressions[expression] ?? asset.expressions.neutral;
  return <div style={{position: 'absolute', width: asset.width, height: asset.height,
    left: x - asset.width * scale / 2, top: close ? 12 : hasForeground ? 87 : 265,
    transform: `scale(${scale})`, transformOrigin: 'top left'}}>
    {draw(asset.body)}
    <div style={{...imageFill, transformOrigin: `${asset.headPivot.x}px ${asset.headPivot.y}px`,
      transform: `translateY(${drop}px) rotate(${angle}deg)`}}>
      {draw(head)}
      {draw(asset.mouths[mouth])}
    </div>
  </div>;
}

type Scene = Timeline['scenes'][number];

function TeachingPanel({event, scene, assets, label, frame}: {
  event: TeachingEvent; scene: Scene; assets: Manifest; label: string; frame: number;
}) {
  const embedded = event.trigger === 'line_start';
  const prop = event.prop ? assets.props[event.prop].image : undefined;
  const progress = Math.min(1, (frame - event.startFrame) / Math.max(1, event.endFrame - event.startFrame - 1));
  const motion = progress * progress * (3 - 2 * progress);
  const x = 178 + (event.speaker === 'left' ? motion : 1 - motion) * 284;
  const art: CSSProperties = {objectFit: 'contain'};
  const cast = scene.actors ? [scene.actors.find(actor => actor.id === event.speaker), scene.actors.find(actor => actor.id !== event.speaker)]
    .filter(actor => actor !== undefined).map(actor => actor.assetId) : [scene.cast.left, scene.cast.right];
  return <div style={{position: 'absolute', left: embedded ? 1194 : 640, top: embedded ? 96 : 216,
    ...(embedded && scene.actors ? {left: 1510, top: 35, transform: 'scale(.53)', transformOrigin: 'top left'} : {}),
    width: 640, height: 624, borderRadius: 28, border: '2px solid #dcb783',
    background: '#faf0d9', boxShadow: '0 16px 40px #0b221d55', display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 12, boxSizing: 'border-box'}}>
    {event.effect !== 'card' && prop && <div style={{position: 'relative', width: 590, height: 275}}>
      {event.effect === 'prop_closeup' && draw(prop, {...imageFill, objectFit: 'contain',
        transform: `scale(${1 + Math.min(1, progress * 4) * .12})`})}
      {event.effect === 'size_compare' && <div style={{height: '100%', display: 'flex', alignItems: 'flex-end',
        justifyContent: 'center', paddingBottom: 18, boxSizing: 'border-box', gap: 34}}>
        {draw(prop, {...art, width: 144, height: 120})}
        {draw(prop, {...art, width: 264, height: 234})}
      </div>}
      {event.effect === 'action_demo' && <>
        <div style={{position: 'absolute', inset: '157px 100px auto', borderTop: '3px dashed #90ab94'}}/>
        {cast.map((id, index) => {
          const actor = assets.characters[id];
          return <div key={index} style={{position: 'absolute', left: 19 + index * 442, top: 100,
            width: 110, height: 110, overflow: 'hidden', background: '#dce8cd', borderRadius: '50%'}}>
            {'image' in actor ? draw(actor.image, {...imageFill, objectFit: 'contain'})
              : draw(actor.expressions.neutral, {position: 'absolute', width: 205, height: 'auto', left: -47, top: -19})}
          </div>;
        })}
        {draw(prop, {position: 'absolute', left: x - 73 - 25, top: 110 - 60 * Math.sin(Math.PI * progress),
          width: 146, height: 110, objectFit: 'contain'})}
      </>}
    </div>}
    {draw(label, {width: 560, height: 'auto', flexShrink: 0})}
  </div>;
}

function Episode({timeline, assets, captions, teachingLabels}: RenderProps) {
  const frame = useCurrentFrame();
  const scene = findAt(timeline.scenes, frame);
  if (!scene) return null;
  const event = findAt(scene.events, frame);
  const background = assets.backgrounds[scene.background];
  if (event.type === 'teaching') {
    return <AbsoluteFill style={{background: '#244a41'}}>
      {draw(background.base, {...imageFill, filter: 'blur(12px) brightness(.54)'})}
      <TeachingPanel event={event} scene={scene} assets={assets} label={teachingLabels[String(event.startFrame)]} frame={frame}/>
    </AbsoluteFill>;
  }
  if (event.type === 'insert') {
    return <AbsoluteFill style={{background: '#294841'}}>
      {draw(assets.props[event.prop].image, {...imageFill, objectFit: 'contain'})}
    </AbsoluteFill>;
  }
  const close = event.shot === 'reaction_closeup';
  const visible: Side[] = close ? [event.focus as Side] : ['left', 'right'];
  const teaching = event.type === 'dialogue' && event.teaching && frame < event.teaching.endFrame ? event.teaching : undefined;
  return <AbsoluteFill style={{background: '#294841'}}>
    {scene.actors ? <Stage scene={scene} event={event} assets={assets} frame={frame}/> : <>
    {teaching && draw(background.base, {...imageFill, filter: 'blur(12px) brightness(.55)'})}
    <div style={teaching ? {position: 'absolute', left: 66, top: 96, width: WIDTH, height: HEIGHT,
      transform: 'scale(.57)', transformOrigin: 'top left', overflow: 'hidden', borderRadius: 30} : imageFill}>
      {draw(background.base, close ? {...imageFill, transform: 'scale(1.18)', filter: 'blur(7px) brightness(.83)'} : imageFill)}
      {visible.map(side => <Character key={side} asset={assets.characters[scene.cast[side]]} side={side} event={event}
        frame={frame} close={close} hasForeground={Boolean(background.foreground)}/>)}
      {!close && background.foreground && draw(background.foreground)}
    </div></>}
    {teaching && <TeachingPanel event={teaching} scene={scene} assets={assets}
      label={teachingLabels[String(teaching.startFrame)]} frame={frame}/>}
    {event.type === 'dialogue' && draw(captions[String(event.startFrame)],
      {position: 'absolute', width: 1624, height: 'auto', bottom: 68, left: 148})}
  </AbsoluteFill>;
}

const defaults: RenderProps = {
  timeline: {schemaVersion: 1, fps: FPS, width: WIDTH, height: HEIGHT, totalFrames: 1, scenes: []},
  assets: {characters: {}, backgrounds: {}, props: {}}, captions: {}, teachingLabels: {},
};

registerRoot(() => <Composition id="Episode" component={Episode} defaultProps={defaults}
  fps={FPS} width={WIDTH} height={HEIGHT} durationInFrames={1}
  calculateMetadata={({props}) => ({durationInFrames: props.timeline.totalFrames})}/>);
