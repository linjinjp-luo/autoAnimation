import {Img, staticFile} from 'remotion';
import type {CSSProperties, ReactNode} from 'react';
import type {Manifest} from '../assets/index.js';
import type {EffectCue} from '../script/schema.js';

const INK = '#2e2a2b';
const stroke = {stroke: INK, strokeWidth: 6, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const};

/** 回弹式出现：前 7 帧从 0 放大到略超 1 再回落，结束前 5 帧淡出。 */
function envelope(frame: number, start: number, end: number) {
  const t = Math.min(1, (frame - start) / 7);
  const c = 1.9;
  const scale = t >= 1 ? 1 : 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
  const opacity = Math.min(1, (end - frame) / 5);
  return {scale: Math.max(0, scale), opacity: Math.max(0, opacity), age: frame - start, life: end - start};
}

function Box({cx, cy, size, scale, opacity, children}: {cx: number; cy: number; size: number; scale: number; opacity: number; children: ReactNode}) {
  const style: CSSProperties = {position: 'absolute', left: cx - size / 2, top: cy - size / 2, width: size, height: size,
    transform: `scale(${scale})`, opacity, overflow: 'visible'};
  return <div style={style}>{children}</div>;
}

const Star = ({x, y, r}: {x: number; y: number; r: number}) => <path d={`M${x},${y - r} Q${x + r * .18},${y - r * .18} ${x + r},${y} ` +
  `Q${x + r * .18},${y + r * .18} ${x},${y + r} Q${x - r * .18},${y + r * .18} ${x - r},${y} Q${x - r * .18},${y - r * .18} ${x},${y - r}Z`}
  fill="#ffe27a" {...stroke} strokeWidth={4}/>;

/**
 * 画在角色头部周围的表演特效。head 是头部中心（屏幕坐标），dir 指向对手方向（左侧角色为 1）。
 */
export function Effect({cue, frame, head, dir, assets}: {
  cue: EffectCue & {startFrame: number; endFrame: number}; frame: number; head: {x: number; y: number}; dir: number; assets: Manifest;
}) {
  const {scale, opacity, age, life} = envelope(frame, cue.startFrame, cue.endFrame);
  const wobble = Math.sin(age / 4);
  switch (cue.type) {
    case 'sweat': {
      const slide = Math.min(1, age / Math.max(1, life - 1)) * 26;
      return <Box cx={head.x - dir * 128} cy={head.y - 70 + slide} size={90} scale={scale} opacity={opacity}>
        <svg viewBox="0 0 90 90" width={90} height={90}><path d="M45,8 C58,30 70,44 70,58 A25,25 0 0 1 20,58 C20,44 32,30 45,8Z" fill="#8fd3f4" {...stroke}/>
          <ellipse cx={36} cy={56} rx={5} ry={9} fill="#ffffff"/></svg>
      </Box>;
    }
    case 'exclaim':
    case 'question': {
      const hop = Math.abs(Math.sin(age / 3)) * (age < 12 ? 12 : 0);
      return <Box cx={head.x + dir * 125} cy={head.y - 175 - hop} size={110} scale={scale} opacity={opacity}>
        <svg viewBox="0 0 110 110" width={110} height={110} style={{transform: `rotate(${dir * 12}deg)`}}>
          {cue.type === 'exclaim' ? <>
            <path d="M42,10 L68,10 L62,70 L48,70Z" fill="#ff6b5b" {...stroke}/><circle cx={55} cy={90} r={10} fill="#ff6b5b" {...stroke}/>
          </> : <>
            <path d="M30,38 C30,10 82,6 82,36 C82,54 58,56 58,72" fill="none" stroke={INK} strokeWidth={24} strokeLinecap="round"/>
            <path d="M30,38 C30,10 82,6 82,36 C82,54 58,56 58,72" fill="none" stroke="#5aa6e8" strokeWidth={13} strokeLinecap="round"/>
            <circle cx={58} cy={94} r={10} fill="#5aa6e8" {...stroke}/>
          </>}
        </svg>
      </Box>;
    }
    case 'anger': {
      const pulse = 1 + .1 * Math.sin(age / 2.5);
      return <Box cx={head.x - dir * 110} cy={head.y - 120} size={90} scale={scale * pulse} opacity={opacity}>
        <svg viewBox="0 0 90 90" width={90} height={90}>
          {[0, 90, 180, 270].map(r => <path key={r} transform={`rotate(${r} 45 45)`} d="M30,14 Q45,30 60,14" fill="none" stroke={INK} strokeWidth={16} strokeLinecap="round"/>)}
          {[0, 90, 180, 270].map(r => <path key={'c' + r} transform={`rotate(${r} 45 45)`} d="M30,14 Q45,30 60,14" fill="none" stroke="#ff4d4d" strokeWidth={8} strokeLinecap="round"/>)}
        </svg>
      </Box>;
    }
    case 'heart': {
      const rise = Math.min(1, age / Math.max(1, life - 1)) * 60;
      return <Box cx={head.x + dir * 120 + wobble * 8} cy={head.y - 110 - rise} size={90} scale={scale} opacity={opacity}>
        <svg viewBox="0 0 90 90" width={90} height={90}><path d="M45,78 C10,52 8,30 22,20 C34,12 44,20 45,30 C46,20 56,12 68,20 C82,30 80,52 45,78Z" fill="#ff7c9c" {...stroke}/></svg>
      </Box>;
    }
    case 'sparkle':
      return <Box cx={head.x} cy={head.y - 40} size={420} scale={1} opacity={opacity}>
        <svg viewBox="0 0 420 420" width={420} height={420}>
          {[[46, 96, 44, 0], [372, 70, 50, 5], [392, 262, 34, 9], [28, 268, 30, 13], [210, 8, 28, 17]].map(([x, y, r, phase]) => {
            const twinkle = .5 + .5 * Math.sin((age + phase) / 4);
            return <g key={phase} transform={`translate(${x} ${y}) scale(${scale * (.6 + .4 * twinkle)}) rotate(${age * 3}) translate(${-x} ${-y})`}><Star x={x} y={y} r={r}/></g>;
          })}
        </svg>
      </Box>;
    case 'thought': {
      const image = cue.prop ? assets.props[cue.prop]?.image : undefined;
      const bx = head.x + dir * 330;
      const by = head.y - 190;
      return <>
        {[[.28, 15], [.5, 22]].map(([t, r], i) => <Box key={i} cx={head.x + dir * (150 + 150 * t)} cy={head.y - 60 - 120 * t} size={r * 2 + 8}
          scale={envelope(frame, cue.startFrame + i * 3, cue.endFrame).scale} opacity={opacity}>
          <svg viewBox={`0 0 ${r * 2 + 8} ${r * 2 + 8}`} width={r * 2 + 8} height={r * 2 + 8}><circle cx={r + 4} cy={r + 4} r={r} fill="#ffffff" {...stroke} strokeWidth={5}/></svg>
        </Box>)}
        <Box cx={bx} cy={by} size={330} scale={envelope(frame, cue.startFrame + 6, cue.endFrame).scale} opacity={opacity}>
          <svg viewBox="0 0 330 330" width={330} height={330} style={{position: 'absolute', inset: 0}}>
            {[[165, 95, 85], [90, 140, 70], [240, 140, 70], [110, 220, 70], [220, 220, 70], [165, 245, 70]].map(([x, y, r], i) =>
              <circle key={i} cx={x} cy={y} r={r} fill="#ffffff" stroke={INK} strokeWidth={12}/>)}
            {[[165, 95, 85], [90, 140, 70], [240, 140, 70], [110, 220, 70], [220, 220, 70], [165, 245, 70]].map(([x, y, r], i) =>
              <circle key={'f' + i} cx={x} cy={y} r={r - 6} fill="#ffffff"/>)}
          </svg>
          {image && <Img src={staticFile(image)} style={{position: 'absolute', left: 30, top: 70, width: 270, height: 200, objectFit: 'contain',
            transform: `rotate(${wobble * 3}deg)`}}/>}
        </Box>
      </>;
    }
  }
}
