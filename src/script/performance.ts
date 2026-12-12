import type {Manifest} from '../assets/index.js';
import {Invalid, type ActorAction, type ModernScene} from './schema.js';

export function checkPerformance(scene: ModernScene, manifest: Manifest, file: string, path: (string | number)[]) {
  const invalid = (field: (string | number)[], message: string): never => { throw new Invalid(file, [...path, ...field], message); };
  const cast = new Map(scene.cast.map(actor => [actor.id, actor]));
  const positions = new Set(scene.cast.map(actor => actor.position));
  if (cast.size !== scene.cast.length) invalid(['cast'], 'Duplicate actor ID');
  if (positions.size !== scene.cast.length) invalid(['cast'], 'Each actor needs a different position');
  const props = new Map((scene.props ?? []).map(prop => [prop.id, prop]));
  if (props.size !== (scene.props?.length ?? 0)) invalid(['props'], 'Duplicate prop instance ID');
  const owners = new Map<string, string>();
  const actorAsset = (id: string, field: (string | number)[]) => {
    const actor = cast.get(id) ?? invalid(field, `Unknown actor ${id}`);
    return manifest.characters[actor.assetId];
  };
  function canHold(actor: string, field: (string | number)[]) {
    const asset = actorAsset(actor, field);
    if (!('gesture' in asset) || !asset.gesture) invalid(field, `${actor} lacks a hand attachment. Choose a prop closeup or a supported actor.`);
  }
  scene.props?.forEach((prop, index) => {
    if (!Object.hasOwn(manifest.props, prop.assetId)) invalid(['props', index, 'assetId'], `Unknown prop asset ${prop.assetId}`);
    if (prop.initialHolder) {
      canHold(prop.initialHolder, ['props', index, 'initialHolder']);
      owners.set(prop.id, prop.initialHolder);
    }
  });
  // 入场/退场：首个进出指令为「入场」的角色开场时不在画面上
  const presence = scene.beats.flatMap((beat, index) => beat.type !== 'dialogue' ? [] : (beat.performance?.actors ?? [])
    .map((cue, i) => ({cue, index, i})).filter(({cue}) => cue.action === 'enter' || cue.action === 'exit')
    .sort((a, b) => a.cue.start - b.cue.start));
  const present = new Set(scene.cast.map(actor => actor.id).filter(id => presence.find(({cue}) => cue.actor === id)?.cue.action !== 'enter'));
  for (const {cue, index, i} of presence) {
    const field = ['beats', index, 'performance', 'actors', i];
    if (cue.action === 'enter' ? present.has(cue.actor) : !present.has(cue.actor)) {
      invalid(field, cue.action === 'enter' ? `${cue.actor} is already on stage` : `${cue.actor} is not on stage`);
    }
    if (cue.action === 'enter') present.add(cue.actor); else present.delete(cue.actor);
  }
  scene.beats.forEach((beat, index) => {
    if (beat.type !== 'dialogue') return;
    beat.addressees?.forEach((id, i) => {
      actorAsset(id, ['beats', index, 'addressees', i]);
      if (id === beat.speaker || beat.addressees?.indexOf(id) !== i) invalid(['beats', index, 'addressees', i], 'Choose a different, unique addressee');
    });
    const data = beat.performance;
    if (!data) return;
    const base = ['beats', index, 'performance'];
    const previous: ActorAction[] = [];
    for (const [i, action] of (data.actors ?? []).entries()) {
      const field = [...base, 'actors', i];
      const asset = actorAsset(action.actor, [...field, 'actor']);
      if ((!action.action && !action.expression && !action.pose) || action.start >= action.end) invalid(field, 'Choose an action, pose or expression and a nonempty interval');
      if (action.expression && (!('expressions' in asset) || !asset.expressions[action.expression])) invalid([...field, 'expression'], 'The actor lacks this expression');
      if (action.pose && (!('poses' in asset) || !asset.poses?.[action.pose])) invalid([...field, 'pose'], 'The actor lacks this pose');
      if (action.action === 'reach' || action.action === 'receive' || action.action === 'show_prop') {
        canHold(action.actor, [...field, 'actor']);
        if (!action.prop) invalid([...field, 'prop'], 'Choose a prop instance');
      }
      if (action.prop && !props.has(action.prop)) invalid([...field, 'prop'], `Unknown prop instance ${action.prop}`);
      if (previous.some(other => other.actor === action.actor &&
          (other.action && action.action || other.expression && action.expression || other.pose && action.pose) &&
          other.start < action.end && action.start < other.end)) invalid(field, 'Overlapping actions for the same actor');
      previous.push(action);
    }
    const propTimes = new Set<string>();
    for (const {cue, i} of (data.props ?? []).map((cue, i) => ({cue, i})).sort((a, b) => a.cue.at - b.cue.at)) {
      const field = [...base, 'props', i];
      if (!props.has(cue.prop)) invalid([...field, 'prop'], `Unknown prop instance ${cue.prop}`);
      const key = `${cue.prop}:${cue.at}`;
      if (propTimes.has(key)) invalid(field, 'Two changes to the same prop at the same time');
      propTimes.add(key);
      if (cue.type === 'handoff') {
        canHold(cue.from, [...field, 'from']);
        canHold(cue.to, [...field, 'to']);
        if (cue.from === cue.to || owners.get(cue.prop) !== cue.from) invalid(field, 'The current holder must transfer to a different actor');
        for (const [actor, kind] of [[cue.from, 'reach'], [cue.to, 'receive']] as const) {
          if (!previous.some(a => a.actor === actor && a.action === kind && a.prop === cue.prop && a.start < cue.at && cue.at < a.end)) invalid(field, `Add matching ${kind} across the handoff for ${actor}`);
        }
        owners.set(cue.prop, cue.to);
      } else if (cue.type === 'hold') {
        canHold(cue.actor, [...field, 'actor']);
        if (owners.has(cue.prop)) invalid(field, 'Use a handoff for a prop already held');
        owners.set(cue.prop, cue.actor);
      } else {
        if (!owners.delete(cue.prop)) invalid(field, 'Only a held prop can be stowed');
      }
    }
    (data.effects ?? []).forEach((cue, i) => {
      const field = [...base, 'effects', i];
      actorAsset(cue.actor, [...field, 'actor']);
      if (cue.start >= cue.end) invalid(field, 'Choose a nonempty interval');
      if (cue.type === 'thought' && (!cue.prop || !Object.hasOwn(manifest.props, cue.prop))) invalid([...field, 'prop'], 'A thought bubble needs a prop image');
      if (cue.type !== 'thought' && cue.prop) invalid([...field, 'prop'], 'Only a thought bubble shows a prop');
    });
    const times = new Set<number>();
    const background = manifest.backgrounds[scene.background];
    (data.camera ?? []).forEach((cue, i) => {
      const field = [...base, 'camera', i];
      if (times.has(cue.at)) invalid(field, 'Two camera changes at the same time');
      times.add(cue.at);
      const shot = cue.type === 'closeup' ? 'reaction_closeup' : cue.type === 'group' ? 'counter_two_shot' : cue.type;
      if (background.supportedShots && !background.supportedShots.includes(shot)) invalid(field, 'Camera is not supported by this background');
      if (cue.type === 'closeup') actorAsset(cue.actor, [...field, 'actor']);
      if (cue.type === 'prop_closeup' && !props.has(cue.prop)) invalid([...field, 'prop'], 'Unknown prop instance');
    });
  });
}
