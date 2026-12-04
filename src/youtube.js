import { execFile, spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const youtubeArgs = [
  '--ignore-config', '--js-runtimes', 'node', '--no-playlist',
  '--socket-timeout', '15', '--retries', '2',
];

export function normalizeYouTubeUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) {
    return null;
  }

  let id;
  if (url.hostname === 'youtu.be') {
    id = /^\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(url.hostname)) {
    id = url.pathname === '/watch'
      ? url.searchParams.get('v')
      : /^\/(?:shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id ?? '')
    ? 'https://www.youtube.com/watch?v=' + id
    : null;
}

export async function getTrackTitle(url, signal) {
  const { stdout } = await exec(
    'yt-dlp',
    [...youtubeArgs, '--skip-download', '--print', '%(title)j', '--', url],
    { signal, timeout: 30_000, maxBuffer: 64 * 1024 },
  );
  const title = JSON.parse(stdout.trim());
  return title.replace(/\s+/g, ' ').trim().slice(0, 200) || url;
}

export function openAudio(url) {
  const source = spawn('yt-dlp', [
    ...youtubeArgs, '--no-progress', '-f', 'bestaudio[ext=webm]/bestaudio',
    '-o', '-', '--', url,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const encoder = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', 'pipe:0', '-vn',
    '-af', 'volume=0.5', '-c:a', 'libopus', '-f', 'ogg', 'pipe:1',
  ], { stdio: ['pipe', 'pipe', 'pipe'] });

  const stream = new PassThrough();
  // Attach a listener even before Discord starts consuming the stream.
  stream.on('error', () => {});

  const processes = [[source, 'yt-dlp'], [encoder, 'ffmpeg']].map(([child, name]) => (
    new Promise((resolve, reject) => {
      let diagnostics = '';
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-2000); });
      child.once('error', reject);
      child.once('close', (code, signal) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(name + ' exited with ' + (code ?? signal) + ': ' + diagnostics.trim()));
        }
      });
    })
  ));

  Promise.all([
    ...processes,
    pipeline(source.stdout, encoder.stdin),
    pipeline(encoder.stdout, stream, { end: false }),
  ]).then(() => stream.end(), error => stream.destroy(error));
  stream.once('close', () => {
    if (source.exitCode === null && source.signalCode === null) source.kill();
    if (encoder.exitCode === null && encoder.signalCode === null) encoder.kill();
  });

  return stream;
}
