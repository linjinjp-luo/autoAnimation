import {checkReferences, loadAssets, lookup} from '../assets/index.js';
import {measureCaptions} from '../render/captions.js';
import {Invalid, loadJson, scriptSchema, sides} from '../script/schema.js';
import {loadVoiceCatalog} from '../voice/index.js';

export async function prepareEpisode(file: string, assetFile: string, voiceConfig?: string) {
  const script = await loadJson(file, scriptSchema);
  const assets = await loadAssets(assetFile);
  checkReferences(script, assets.manifest, file);
  const captions = measureCaptions(script, file);
  const catalog = await loadVoiceCatalog(voiceConfig);
  const voiceKeys = new Map<string, string>();
  script.scenes.forEach((scene, sceneIndex) => {
    for (const side of sides) {
      const key = scene.voiceOverrides?.[side];
      if (key !== undefined && !lookup(catalog.settings.voices, key)) {
        throw new Invalid(file, ['scenes', sceneIndex, 'voiceOverrides', side], `Unknown voice preset ${key}`);
      }
    }
    scene.beats.forEach((beat, index) => {
      if (beat.type !== 'dialogue') return;
      const voiceKey = scene.voiceOverrides?.[beat.speaker] ?? assets.manifest.characters[scene.cast[beat.speaker]].voiceKey;
      if (!lookup(catalog.settings.voices, voiceKey)) {
        throw new Invalid(file, ['scenes', sceneIndex, 'cast', beat.speaker], `Character defaults to unknown voice preset ${voiceKey}`);
      }
      voiceKeys.set(`${sceneIndex}:${index}`, voiceKey);
    });
  });
  return {script, assets, captions, catalog, voiceKeys};
}
