import { AudioPlayerStatus, createAudioPlayer, createAudioResource, StreamType } from '@discordjs/voice';
import { getTrackTitle, openAudio } from './youtube.js';

export class MusicSession {
  constructor(connection, {
    player = createAudioPlayer(),
    getTitle = getTrackTitle,
    playAudio = openAudio,
  } = {}) {
    this.connection = connection;
    this.player = player;
    this.getTitle = getTitle;
    this.playAudio = playAudio;
    this.queue = [];
    this.current = null;
    this.closed = false;
    connection.subscribe(player);
    player.on(AudioPlayerStatus.Idle, previous => {
      this.finish(previous.resource?.metadata);
    });
    player.on(AudioPlayerStatus.Playing, (_, state) => {
      const track = state.resource.metadata;
      if (this.current === track && !track.announced) {
        track.announced = true;
        track.notify('播放 ' + track.title);
      }
    });
    player.on('error', error => {
      this.fail(error.resource?.metadata, error);
    });
  }

  enqueue(url, notify) {
    if (this.closed || this.queue.length >= 20) return false;
    const waiting = this.current !== null;
    this.queue.push({ url, title: url, notify });
    if (waiting) notify('加入播放佇列：' + url);
    void this.playNext();
    return true;
  }

  async playNext() {
    if (this.closed || this.current || this.queue.length === 0) return;

    const track = this.queue.shift();
    const controller = new AbortController();
    this.current = track;
    track.cancel = () => controller.abort();

    try {
      track.title = await this.getTitle(track.url, controller.signal);
      if (this.current !== track) return;

      const audio = this.playAudio(track.url);
      track.cancel = () => audio.destroy();
      audio.once('error', error => this.fail(track, error));
      this.player.play(createAudioResource(audio, {
        inputType: StreamType.OggOpus,
        metadata: track,
      }));
    } catch (error) {
      this.fail(track, error);
    }
  }

  fail(track, error) {
    if (!track || this.current !== track) return;
    console.error('Playback failed:', error.message);
    track.notify('無法播放這首歌，會繼續播放佇列中的下一首。');
    this.finish(track);
  }

  finish(track) {
    if (!track || this.current !== track) return;
    this.current = null;
    this.player.stop(true);
    track.cancel();
    void this.playNext();
  }

  skip() {
    if (!this.current) return false;
    this.finish(this.current);
    return true;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.queue.length = 0;
    this.finish(this.current);
  }
}
