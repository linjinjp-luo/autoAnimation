import {parseArgs} from 'node:util';
import {loadAssets, lookup} from '../assets/index.js';
import {prepareEpisode} from '../export/prepare.js';
import {Invalid} from '../script/schema.js';
import {ageGroups, loadVoiceCatalog, previewVoice, voicePresentations} from '../voice/index.js';

const usage = 'npm run cli -- validate <script.json> --assets <manifest.json> [--voice-config <file>]\n' +
  'npm run cli -- render <script.json> --assets <manifest.json> --out <video.mp4> [--voice fixture|voicevox] [--voice-config <file>]\n' +
  'npm run cli -- characters [--assets <manifest.json>]\n' +
  'npm run cli -- voices [--age-group adult|childlike] [--voice-presentation masculine|feminine|neutral] [--voice-config <file>]\n' +
  'npm run cli -- preview-voice --voice <voiceKey> --text <Japanese> --out <audio.wav> [--voice-config <file>]';

async function main() {
  let invocation;
  try {
    invocation = parseArgs({
      allowPositionals: true,
      options: {
        assets: {type: 'string'}, out: {type: 'string'}, voice: {type: 'string'}, text: {type: 'string'},
        'voice-config': {type: 'string'}, 'age-group': {type: 'string'}, 'voice-presentation': {type: 'string'},
      },
    });
  } catch (error) {
    throw new Invalid('arguments', [], `${String(error)}\n${usage}`);
  }
  const {positionals, values} = invocation;
  const [command, file] = positionals;
  const config = values['voice-config'];
  function checkFlags(positions: number, allowed: string[]) {
    if (positionals.length !== positions || Object.keys(values).some(key => key !== 'voice-config' && !allowed.includes(key))) {
      throw new Invalid('arguments', [], usage);
    }
  }
  if (command === 'characters') {
    checkFlags(1, ['assets']);
    if (config !== undefined) throw new Invalid('arguments', ['voice-config'], 'Use --assets to select a character catalogue');
    const {manifest, profiles} = await loadAssets(values.assets ?? 'assets/manifest.json');
    for (const [id, character] of Object.entries(manifest.characters)) {
      const profile = profiles && lookup(profiles, id);
      console.log([id, profile?.displayName ?? id, 'image' in character ? 'image' : 'layered', character.voiceKey].join('\t'));
    }
    return;
  }
  if (command === 'voices') {
    checkFlags(1, ['age-group', 'voice-presentation']);
    const age = values['age-group'];
    const presentation = values['voice-presentation'];
    if (age !== undefined && !ageGroups.some(group => group === age)) throw new Invalid('arguments', ['age-group'], 'Unknown age group');
    if (presentation !== undefined && !voicePresentations.some(item => item === presentation)) {
      throw new Invalid('arguments', ['voice-presentation'], 'Unknown voice presentation');
    }
    const {settings} = await loadVoiceCatalog(config);
    const voices = Object.entries(settings.voices).filter(([, preset]) =>
      (age === undefined || preset.ageGroup === age) && (presentation === undefined || preset.voicePresentation === presentation));
    if (!voices.length) console.log('No voice presets match these filters.');
    else for (const [key, preset] of voices) {
      console.log([key, preset.label, preset.provider, preset.speaker, preset.speed, preset.ageGroup, preset.voicePresentation]
        .map(value => value ?? '—').join('\t'));
    }
    return;
  }
  if (command === 'preview-voice') {
    checkFlags(1, ['voice', 'text', 'out']);
    if (!values.voice || !values.text?.trim() || !/\.wav$/i.test(values.out ?? '')) throw new Invalid('arguments', [], usage);
    await previewVoice(values.voice, values.text, values.out!, config);
    console.log(`[done] voice=${values.voice} ${values.out}`);
    return;
  }
  if (command !== 'render' && command !== 'validate') throw new Invalid('arguments', [], usage);
  checkFlags(2, command === 'render' ? ['assets', 'out', 'voice'] : ['assets']);
  if (!file || !values.assets) throw new Invalid('arguments', [], usage);
  if (command === 'validate') {
    const {script, captions} = await prepareEpisode(file, values.assets, config);
    console.log(`[validate] ${file}: ${script.scenes.length} scene(s), ${captions.size} dialogue(s)`);
  } else {
    if (!/\.mp4$/i.test(values.out ?? '') ||
        (values.voice !== undefined && values.voice !== 'fixture' && values.voice !== 'voicevox')) {
      throw new Invalid('arguments', [], usage);
    }
    const {renderEpisode} = await import('../export/index.js');
    await renderEpisode({file, assetFile: values.assets, out: values.out!, voice: values.voice, config});
  }
}

main().catch((error: unknown) => {
  const failure = error as Error & {exitCode?: number};
  console.error(`[${failure instanceof Invalid ? 'validate' : failure.exitCode === 3 ? 'voice' : 'render'}] ${failure.message}`);
  process.exitCode = failure instanceof Invalid ? 2 : failure.exitCode ?? 4;
});
