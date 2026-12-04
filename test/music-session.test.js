import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { AudioPlayerStatus } from '@discordjs/voice';
import { MusicSession } from '../src/music-session.js';

class FakePlayer extends EventEmitter {
  play(resource) {
    this.resource = resource;
    this.emit(AudioPlayerStatus.Playing, {}, { resource });
  }

  stop() {
    if (!this.resource) return;
    const resource = this.resource;
    this.resource = null;
    resource.playStream.destroy();
    this.emit(AudioPlayerStatus.Idle, { resource });
  }
}

function setup(getTitle = async url => url) {
  const player = new FakePlayer();
  const audio = [];
  const notices = [];
  const session = new MusicSession({ subscribe() {} }, {
    player,
    getTitle,
    playAudio: url => {
      const stream = new PassThrough();
      audio.push({ url, stream });
      return stream;
    },
  });
  return { session, player, audio, notices, notify: text => notices.push(text) };
}

test('plays each of three queued tracks once and in order', async () => {
  const { session, player, audio, notify } = setup();
  for (const name of ['first', 'second', 'third']) session.enqueue(name, notify);

  for (const name of ['first', 'second', 'third']) {
    await setImmediate();
    assert.equal(session.current.title, name);
    player.stop();
  }
  assert.deepEqual(audio.map(entry => entry.url), ['first', 'second', 'third']);
  assert.equal(session.current, null);
  assert.equal(session.queue.length, 0);
});

test('skip cancels pending metadata and ignores late completion', async () => {
  let completeFirst;
  let firstSignal;
  const first = new Promise(resolve => { completeFirst = resolve; });
  const { session, audio, notify } = setup((url, signal) => {
    if (url !== 'first') return Promise.resolve(url);
    firstSignal = signal;
    return first;
  });

  session.enqueue('first', notify);
  session.enqueue('second', notify);
  assert.equal(session.skip(), true);
  assert.equal(firstSignal.aborted, true);
  completeFirst('first');
  await setImmediate();
  assert.deepEqual(audio.map(entry => entry.url), ['second']);
  session.close();
  assert.equal(audio[0].stream.destroyed, true);
  assert.equal(session.enqueue('third', notify), false);
});

test('a failed media stream advances the queue and does not affect the next track', async () => {
  const { session, audio, notices, notify } = setup();
  session.enqueue('first', notify);
  session.enqueue('second', notify);
  await setImmediate();
  audio[0].stream.destroy(new Error('test stream failure'));
  await setImmediate();
  assert.equal(session.current.title, 'second');
  assert.equal(notices.filter(message => message.includes('無法播放')).length, 1);
  session.close();
});
