import {spawn} from 'node:child_process';

export const ffmpeg = () => process.env.FFMPEG_PATH || 'ffmpeg';
export const ffprobe = () => process.env.FFPROBE_PATH || 'ffprobe';

export function run(tool: string, args: string[], output: 'stdout' | 'stderr' = 'stdout'): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(tool, args, {stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true});
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', data => { stdout += data; });
    child.stderr.setEncoding('utf8').on('data', data => { stderr = (stderr + data).slice(-12000); });
    child.on('error', error => reject(new Error(`${tool}: ${error.message}`)));
    child.on('close', (code, signal) => {
      if (code === 0) resolve(output === 'stderr' ? stderr : stdout);
      else reject(new Error(`${tool} exited with ${code ?? signal}: ${stderr.trim()}`));
    });
  });
}
