/** Makes videos and pictures smaller with ffmpeg (installed on the server by deploy/install.sh and deploy/update.sh). */
import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { BadFile, type Shrinker, type VideosConfig } from './videos';

/** Players' files: only real video and picture formats, so a playlist dressed up as a video can't make ffmpeg open other files. */
const VIDEO_FORMATS = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,matroska,webm,avi'];
const PICTURE_FORMATS = ['-protocol_whitelist', 'file', '-format_whitelist', 'png_pipe,jpeg_pipe,webp_pipe,bmp_pipe,gif'];
const AUDIO_KBPS = 48;

/** Runs a program at the lowest priority, so the bot keeps answering while a video is being made smaller. */
function run(program: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(program, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      p.kill('SIGKILL');
    }, timeoutMs);
    p.once('spawn', () => {
      try {
        setPriority(p.pid!, constants.priority.PRIORITY_LOW);
      } catch {
        /* it already ended, or isn't allowed: normal priority then */
      }
    });
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err = (err + d).slice(-2000)));
    p.once('error', (e) => {
      clearTimeout(timer);
      reject((e as NodeJS.ErrnoException).code === 'ENOENT' ? new Error(`${program} isn't installed on the server yet`) : e);
    });
    p.once('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else if (late) reject(new BadFile('it took too long to make smaller'));
      // Stopped from outside (the bot is restarting, the server ran out of memory): try again later.
      else if (signal) reject(new Error(`${program} was stopped (${signal})`));
      else reject(new BadFile(`the file couldn't be read (${err.trim().split('\n').at(-1)?.slice(0, 80) || `code ${code}`})`));
    });
  });
}

/** The video bitrate (kbit/s) that keeps a video of this length under `maxBytes`, whatever is on screen. */
export function videoKbps(maxBytes: number, seconds: number): number {
  // The encoder may run ahead by its buffer of 2 seconds; 3% is for the file's index.
  return Math.floor((maxBytes * 8 * 0.97) / 1000 / (seconds + 2)) - AUDIO_KBPS;
}

export function ffmpegShrinker(c: VideosConfig): Shrinker {
  const timeout = c.timeout_min * 60_000;
  return {
    async video(from, to, maxBytes) {
      const seconds = Number((await run('ffprobe', ['-v', 'error', ...VIDEO_FORMATS, '-show_entries', 'format=duration', '-of', 'csv=p=0', from], 60_000)).trim());
      if (!(seconds > 0)) throw new BadFile("the video doesn't say how long it is");
      let kbps = videoKbps(maxBytes, seconds);
      if (kbps < 50) throw new BadFile(`it's ${Math.round(seconds / 60)} minutes long`);
      const side = `'if(gt(iw,ih),min(${c.max_side},iw),-2)':'if(gt(iw,ih),-2,min(${c.max_side},ih))'`;
      for (let tries = 0; ; tries++) {
        // Good quality where there's room (crf), never over the size (maxrate).
        await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...VIDEO_FORMATS, '-i', from, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '-1',
          '-vf', `scale=${side},format=yuv420p`, '-fpsmax', String(c.max_fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`,
          '-c:a', 'aac', '-ac', '1', '-b:a', `${AUDIO_KBPS}k`, '-movflags', '+faststart', to], timeout);
        const size = (await stat(to)).size;
        if (size <= maxBytes) return kbps;
        if (tries) throw new BadFile("it couldn't be made small enough");
        kbps = Math.floor(kbps * (maxBytes / size) * 0.95);
      }
    },
    async picture(from, to) {
      await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...PICTURE_FORMATS, '-i', from, '-map_metadata', '-1', '-frames:v', '1', '-q:v', '2', to], 60_000);
    },
  };
}
