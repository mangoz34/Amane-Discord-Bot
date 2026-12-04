import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { getTrackTitle, normalizeYouTubeUrl, openAudio } from '../src/youtube.js';

const url = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';

test('accepts individual YouTube links and normalizes them', () => {
  for (const input of [
    url + '&list=ignored',
    'https://youtu.be/jNQXAC9IVRw?t=1',
    'https://www.youtube.com/shorts/jNQXAC9IVRw',
  ]) assert.equal(normalizeYouTubeUrl(input), url);

  for (const input of [
    '', 'https://youtube.com.example/watch?v=jNQXAC9IVRw',
    'https://example.com@youtube.com/watch?v=jNQXAC9IVRw',
    'https://youtube.com/playlist?list=jNQXAC9IVRw',
    'https://youtu.be/jNQXAC9IVRw/extra', 'file:///tmp/audio.wav',
  ]) assert.equal(normalizeYouTubeUrl(input), null);
});

test('converts extractor audio to Ogg Opus and surfaces extractor failure', { timeout: 15_000 }, async t => {
  const tools = await mkdtemp(join(tmpdir(), 'amane-audio-'));
  const originalPath = process.env.PATH;
  t.after(async () => {
    process.env.PATH = originalPath;
    await rm(tools, { recursive: true, force: true });
  });
  process.env.PATH = tools + delimiter + originalPath;
  const sample = join(tools, 'sample.wav');
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'sine=frequency=440:duration=0.2', sample,
  ]);

  await writeFile(join(tools, 'yt-dlp'), [
    '#!/usr/bin/env node',
    "const { createReadStream } = require('node:fs');",
    "if (process.argv.at(-1).includes('notAVideo00')) process.exit(9);",
    "if (process.argv.includes('--skip-download')) console.log(JSON.stringify('Test track'));",
    'else createReadStream(' + JSON.stringify(sample) + ').pipe(process.stdout);',
  ].join('\n'), { mode: 0o755 });

  assert.equal(await getTrackTitle(url), 'Test track');
  const chunks = [];
  for await (const chunk of openAudio(url)) chunks.push(chunk);
  const audio = Buffer.concat(chunks);
  assert.equal(audio.subarray(0, 4).toString(), 'OggS');
  assert.ok(audio.includes(Buffer.from('OpusHead')));
  await assert.rejects(async () => {
    for await (const chunk of openAudio('https://www.youtube.com/watch?v=notAVideo00')) void chunk;
  });
});
