"""Run the CLI rejection and timeout cases against a local stand-in engine."""

import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread


OUTPUT = Path('deliverables/acceptance')
CLI = ['node', '.build/src/cli/index.js', 'render']


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def render(script, output, env, *options):
    args = [*CLI, str(script), '--assets', 'assets/manifest.json', '--out', str(output), *options]
    completed = subprocess.run(args, env=env, capture_output=True, text=True, encoding='utf-8')
    return {
        'command': args,
        'voicevoxUrl': env.get('VOICEVOX_URL', 'http://127.0.0.1:50021'),
        'exitCode': completed.returncode,
        'stdout': completed.stdout,
        'stderr': completed.stderr,
    }


def file_hash(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    fixtures = OUTPUT / 'fixtures'
    fixtures.mkdir(parents=True, exist_ok=True)
    episode = json.loads(Path('examples/episode-01.json').read_text(encoding='utf-8'))
    family = json.loads(Path('examples/family-gift.json').read_text(encoding='utf-8'))
    queries = []

    class EngineStub(BaseHTTPRequestHandler):
        def do_GET(self):
            queries.append(self.path)
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'[{"styles":[{"id":2,"type":"talk"},{"id":11,"type":"talk"}]}]')

        def do_POST(self):
            queries.append(self.path)
            time.sleep(1)

        def log_message(self, *_args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), EngineStub) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        fake = {**os.environ, 'VOICEVOX_URL': f'http://127.0.0.1:{server.server_port}'}
        invalid = []
        try:
            cases = [
                ('role', episode, ('scenes', 0, 'cast', 'left'), 'missing'),
                ('background', episode, ('scenes', 0, 'background'), 'missing'),
                ('action', episode, ('scenes', 0, 'beats', 0, 'action'), 'jump'),
                ('subtitle', episode, ('scenes', 0, 'beats', 0, 'zh'), '请' * 180),
                ('emotion', episode, ('scenes', 0, 'beats', 0, 'emotion'), 'unknown'),
                ('voice', family, ('scenes', 1, 'voiceOverrides', 'right'), 'unknown'),
                ('location', family, ('scenes', 0, 'locationTag'), 'outdoors'),
            ]
            for label, source, path, value in cases:
                sample = copy.deepcopy(source)
                parent = sample
                for key in path[:-1]:
                    parent = parent[key]
                parent[path[-1]] = value
                filename = fixtures / (label + '.json')
                save_json(filename, sample)
                target = fixtures / (label + '.mp4')
                result = render(filename, target, fake)
                pointer = '/' + '/'.join(map(str, path))
                assert result['exitCode'] == 2 and pointer in result['stderr'], result
                assert not queries and not target.exists(), result
                invalid.append({'case': label, 'pointer': pointer, 'engineRequests': len(queries), **result})
            save_json(OUTPUT / 'invalid-inputs.json', invalid)

            # Use a short real episode for the recovery while preserving a complete MP4 as the baseline.
            sample = copy.deepcopy(episode)
            sample['scenes'] = sample['scenes'][:1]
            sample['scenes'][0]['beats'] = [sample['scenes'][0]['beats'][i] for i in (0, 6, 8)]
            script = fixtures / 'timeout-script.json'
            config = fixtures / 'timeout-voices.json'
            save_json(script, sample)
            save_json(config, {
                'cacheVersion': 'acceptance-timeout', 'timeoutMs': 250,
                'voices': {'mika': {'speaker': 2, 'speed': .9}, 'ren': {'speaker': 11, 'speed': .9}},
            })
            target = OUTPUT / 'ac05-recovery.mp4'
            sidecar = target.with_suffix('.timeline.json')
            shutil.copyfile('deliverables/episode-01.mp4', target)
            shutil.copyfile('deliverables/episode-01.timeline.json', sidecar)
            before = [file_hash(target), file_hash(sidecar)]
            failed = render(script, target, fake, '--voice-config', str(config))
            assert failed['exitCode'] == 3 and 'attempt 2: timeout' in failed['stderr'], failed
            assert 'scene=checkout beat=0 voice=mika' in failed['stderr'], failed
            after = [file_hash(target), file_hash(sidecar)]
            assert before == after and not Path(str(target) + '.lock').exists(), failed
            assert len(queries) == 3 and queries[0] == '/speakers'
            assert all(url.startswith('/audio_query?') for url in queries[1:])
        finally:
            server.shutdown()
            thread.join()

    restored = render(script, target, os.environ)
    assert restored['exitCode'] == 0 and before[0] != file_hash(target), restored
    save_json(OUTPUT / 'timeout-recovery.json', {
        'failure': failed, 'engineRequests': queries, 'before': before, 'afterTimeout': after, 'recovery': restored,
        'afterRecovery': [file_hash(target), file_hash(sidecar)],
    })
    print('CLI rejection and timeout recovery checks passed.')


if __name__ == '__main__':
    main()
