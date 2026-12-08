import {checkReferences, loadAssets, lookup} from '../assets/index.js';
import {measureCaptions} from '../render/captions.js';
import {Invalid, isModern, loadJson, parseJson, sceneCast, scriptSchema, type Script} from '../script/schema.js';
import {loadVoiceCatalog} from '../voice/index.js';

export async function prepareEpisode(file: string, assetFile: string, voiceConfig?: string) {
  return prepareScript(await loadJson(file, scriptSchema), file, assetFile, voiceConfig);
}

export async function prepareDraft(raw: unknown, assetFile: string, voiceConfig?: string) {
  return prepareScript(parseJson(raw, 'draft', scriptSchema), 'draft', assetFile, voiceConfig);
}

async function prepareScript(script: Script, file: string, assetFile: string, voiceConfig?: string) {
  const assets = await loadAssets(assetFile);
  checkReferences(script, assets.manifest, file);
  const captions = measureCaptions(script, file);
  const catalog = await loadVoiceCatalog(voiceConfig);
  const voiceKeys = new Map<string, string>();
  script.scenes.forEach((scene, sceneIndex) => {
    const cast = sceneCast(scene);
    for (const [index, member] of cast.entries()) {
      const key = member.voiceKey;
      if (key !== undefined && !lookup(catalog.settings.voices, key)) {
        const field = isModern(scene) ? ['cast', index, 'voiceKey'] : ['voiceOverrides', member.id];
        throw new Invalid(file, ['scenes', sceneIndex, ...field], `Unknown voice preset ${key}`);
      }
    }
    scene.beats.forEach((beat, index) => {
      if (beat.type !== 'dialogue') return;
      const memberIndex = cast.findIndex(member => member.id === beat.speaker);
      const member = cast[memberIndex];
      const voiceKey = member.voiceKey ?? assets.manifest.characters[member.assetId].voiceKey;
      if (!lookup(catalog.settings.voices, voiceKey)) {
        throw new Invalid(file, ['scenes', sceneIndex, 'cast', isModern(scene) ? memberIndex : beat.speaker], `Character defaults to unknown voice preset ${voiceKey}`);
      }
      voiceKeys.set(`${sceneIndex}:${index}`, voiceKey);
    });
  });
  return {script, assets, captions, catalog, voiceKeys};
}
