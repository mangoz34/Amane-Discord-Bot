import { execFileSync } from 'node:child_process';
import {
  ChannelType, Client, Events, GatewayIntentBits, PermissionFlagsBits,
} from 'discord.js';
import {
  entersState, joinVoiceChannel, VoiceConnectionStatus,
} from '@discordjs/voice';
import { legacyReplies } from './legacy-replies.js';
import { MusicSession } from './music-session.js';
import { normalizeYouTubeUrl } from './youtube.js';

const token = process.env.DISCORD_TOKEN?.trim();
const prefix = process.env.BOT_PREFIX?.trim() || '!!';
if (!token) {
  console.error('Set DISCORD_TOKEN in .env or in the process environment.');
  process.exit(1);
}
for (const [command, flag] of [['yt-dlp', '--version'], ['ffmpeg', '-version']]) {
  try {
    execFileSync(command, [flag], { stdio: 'ignore', timeout: 10_000 });
  } catch {
    console.error('Install ' + command + ' and make it available on PATH.');
    process.exit(1);
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.MessageContent,
  ],
  allowedMentions: { parse: [], repliedUser: false },
});
const sessions = new Map();
const commands = new Set(['join', 'leave', 'play', 'pause', 'resume', 'skip', 'queue']);

function removeSession(guildId, session) {
  if (sessions.get(guildId) !== session) return;
  sessions.delete(guildId);
  session.close();
  if (session.connection.state.status !== VoiceConnectionStatus.Destroyed) {
    session.connection.destroy();
  }
}

function join(channel) {
  const { guild, id: channelId } = channel;
  const connection = joinVoiceChannel({
    channelId,
    guildId: guild.id,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  const session = new MusicSession(connection);
  sessions.set(guild.id, session);
  connection.on('error', error => console.error('Voice connection error:', error.message));
  connection.on(VoiceConnectionStatus.Destroyed, () => removeSession(guild.id, session));
  connection.on(VoiceConnectionStatus.Disconnected, () => {
    void entersState(connection, VoiceConnectionStatus.Ready, 10_000)
      .catch(() => removeSession(guild.id, session));
  });
  return session;
}

function queueMessage(session) {
  const current = session.current ? '目前播放：' + session.current.title : '目前沒有音樂。';
  const lines = [current.slice(0, 250)];
  for (const [index, track] of session.queue.entries()) {
    const line = (index + 1) + '. ' + track.title.slice(0, 150);
    if (lines.join('\n').length + line.length > 1850) {
      lines.push('另有 ' + (session.queue.length - index) + ' 首待播。');
      break;
    }
    lines.push(line);
  }
  return lines.join('\n');
}

async function onMessage(message) {
  if (!message.inGuild() || message.author.bot) return;
  const content = message.content.trim();
  const notify = text => {
    void message.channel.send(text).catch(error => console.error('Message delivery failed:', error.message));
  };

  if (!content.startsWith(prefix)) {
    const reply = content === 'Minecraft' ? process.env.MINECRAFT_SERVER : legacyReplies.get(content);
    if (reply) notify(reply);
    return;
  }

  const [command, ...args] = content.slice(prefix.length).split(/\s+/);
  if (!commands.has(command)) return;
  const channel = message.member?.voice.channel;
  const session = sessions.get(message.guildId);

  if (command === 'queue') {
    notify(session ? queueMessage(session) : '目前沒有音樂。');
    return;
  }

  if (command === 'join') {
    if (!channel || channel.type !== ChannelType.GuildVoice) {
      notify('請先加入一般語音頻道。');
      return;
    }
    if (session) {
      notify(session.connection.joinConfig.channelId === channel.id
        ? '天音已經在這個語音頻道了。'
        : '天音正在另一個語音頻道。');
      return;
    }
    const permissions = channel.permissionsFor(client.user);
    if (!permissions?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak])) {
      notify('天音需要這個語音頻道的連線和說話權限。');
      return;
    }
    const joined = join(channel);
    try {
      await entersState(joined.connection, VoiceConnectionStatus.Ready, 15_000);
      if (sessions.get(message.guildId) === joined) notify('天音來囉 <3');
    } catch {
      if (sessions.get(message.guildId) === joined) {
        removeSession(message.guildId, joined);
        notify('無法連上語音頻道，請再試一次。');
      }
    }
    return;
  }

  if (!session || !channel || channel.id !== session.connection.joinConfig.channelId) {
    notify('請先和天音加入同一個語音頻道（' + prefix + 'join）。');
    return;
  }

  switch (command) {
    case 'play': {
      if (session.connection.state.status !== VoiceConnectionStatus.Ready) {
        notify('天音還在連線中，請稍後再試。');
        return;
      }
      const url = args.length === 1 && normalizeYouTubeUrl(args[0]);
      if (!url) {
        notify('用法：' + prefix + 'play <YouTube 影片網址>');
      } else if (!session.enqueue(url, notify)) {
        notify('播放佇列已滿（最多 20 首待播）。');
      }
      break;
    }
    case 'pause':
      notify(session.player.pause() ? '已暫停。' : '目前沒有可暫停的歌曲。');
      break;
    case 'resume':
      notify(session.player.unpause() ? '繼續播放。' : '目前沒有暫停的歌曲。');
      break;
    case 'skip':
      notify(session.skip() ? '已跳過。' : '目前沒有可跳過的歌曲。');
      break;
    case 'leave':
      removeSession(message.guildId, session);
      notify('天音離開語音頻道了。');
      break;
  }
}

client.on(Events.MessageCreate, message => {
  void onMessage(message).catch(error => console.error('Command failed:', error.message));
});
client.once(Events.ClientReady, ready => console.log('Signed in as ' + ready.user.tag));
client.on(Events.Error, error => console.error('Discord client error:', error.message));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    for (const [guildId, session] of sessions) removeSession(guildId, session);
    client.destroy();
  });
}

client.login(token).catch(error => {
  console.error('Discord login failed:', error.message);
  client.destroy();
  process.exitCode = 1;
});
