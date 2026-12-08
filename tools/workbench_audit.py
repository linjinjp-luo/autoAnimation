"""Inspect the workbench browser-test artifacts and extract the important frames."""

import hashlib
import io
import json
from pathlib import Path
import subprocess

from PIL import Image


OUTPUT = Path('deliverables/v1.3')


def read(name):
    return json.loads((OUTPUT / name).read_text(encoding='utf-8'))


def save(name, value):
    (OUTPUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def probe(stem):
    result = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_streams', '-show_format',
                                                '-of', 'json', str(OUTPUT / (stem + '.mp4'))]))
    save(stem + '.ffprobe.json', result)
    streams = {stream['codec_type']: stream for stream in result['streams']}
    video, audio = streams['video'], streams['audio']
    assert (video['codec_name'], video['width'], video['height'], video['avg_frame_rate']) == ('h264', 1920, 1080, '30/1')
    assert (audio['codec_name'], audio['sample_rate'], audio['channels']) == ('aac', '48000', 2)
    timeline = read(stem + '.timeline.json')
    assert int(video['nb_frames']) == timeline['totalFrames']
    assert audio['duration_ts'] == timeline['totalFrames'] * 1600
    return timeline


def frame(stem, number):
    data = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(OUTPUT / (stem + '.mp4')), '-vf',
                                   f'select=eq(n\\,{number}),scale=640:360', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'])
    return Image.open(io.BytesIO(data)).convert('RGB')


def ms_range(first, end):
    return {'startFrame': first, 'endFrameExclusive': end, 'seconds': [round(first / 30, 3), round(end / 30, 3)]}


ai = probe('ai-draft')
three = probe('three-actors')
browser = read('browser-results.json')
photo_ai = next(event for event in ai['scenes'][0]['events'] if event.get('teaching', {}).get('term') == '写真')
assert photo_ai['teaching']['startFrame'] == photo_ai['startFrame']
assert photo_ai['voiceKey'] == 'sayo'
workdir = Path('out/workbench') / browser['ai-draft'].split('/')[-2]
digest = lambda file: hashlib.sha256(file.read_bytes()).hexdigest()
assert digest(OUTPUT / 'voice-preview.wav') == digest(workdir / photo_ai['audioPath'])

scene = three['scenes'][0]
photo, delivery, handkerchief = (scene['events'][i] for i in (2, 4, 5))
photo_camera = photo['performance']['camera']
cloth_camera = handkerchief['performance']['camera']
transfer = delivery['performance']['props'][0]
assert (photo_camera[0]['frame'], cloth_camera[0]['frame']) == (photo['startFrame'], handkerchief['startFrame'])
assert (delivery['speaker'], delivery['voiceKey'], transfer['from'], transfer['to']) == ('li', 'ren', 'li', 'ono')
observer = next(cue for cue in delivery['performance']['actors'] if cue['actor'] == 'tanaka')
assert observer['expression'] == 'surprised' and observer['startFrame'] <= transfer['frame'] < observer['endFrame']
assert scene['propChanges'][-1]['to'] == 'ono'
assert next(actor for actor in scene['actors'] if actor['id'] == 'ono')['position'] == 'center'

marks = [photo_camera[0]['frame'] + 4, transfer['transition']['startFrame'], transfer['frame'],
         transfer['transition']['endFrame'], cloth_camera[0]['frame'] + 4, cloth_camera[1]['frame'] + 4]
grid = Image.new('RGB', (3 * 640, 2 * 360))
for index, number in enumerate(marks):
    grid.paste(frame('three-actors', number), ((index % 3) * 640, (index // 3) * 360))
grid.save(OUTPUT / 'three-actors-keyframes.png')

evidence = {
    'aiPhoto': ms_range(photo_ai['teaching']['startFrame'], photo_ai['teaching']['endFrame']),
    'voicePreviewMatchesRenderedWav': True,
    'photoCloseup': ms_range(photo_camera[0]['frame'], photo_camera[1]['frame']),
    'handoff': {**ms_range(transfer['transition']['startFrame'], transfer['transition']['endFrame']),
                'transferFrame': transfer['frame'], 'transferSeconds': round(transfer['frame'] / 30, 3),
                'from': transfer['from'], 'to': transfer['to']},
    'tanakaReaction': ms_range(observer['startFrame'], observer['endFrame']),
    'handkerchiefCloseup': ms_range(cloth_camera[0]['frame'], cloth_camera[1]['frame']),
    'keyframes': marks,
}
if browser.get('longer-dialogue'):
    longer = probe('longer-dialogue')
    shifted = next(cue for cue in longer['scenes'][0]['propChanges'] if cue['type'] == 'handoff')
    assert shifted['frame'] - transfer['frame'] == browser['shiftFrames'] > 0
    evidence['handoffShiftFrames'] = browser['shiftFrames']
save('media-audit.json', evidence)
print(json.dumps(evidence, ensure_ascii=True))
