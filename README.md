# Amane Discord Bot

Amane plays YouTube audio in Discord voice channels. Each server has its own playback queue, with text commands for pausing, resuming, and skipping tracks.

## Run locally

You need Node.js 22.12 or newer, FFmpeg with the `libopus` encoder, and a current [yt-dlp](https://github.com/yt-dlp/yt-dlp) installation with its JavaScript challenge scripts. FFmpeg and yt-dlp must be on the bot process's `PATH`. If installing yt-dlp with pip, use `pip install -U 'yt-dlp[default]'` in a virtual environment and keep that environment on `PATH` when running the bot.

1. Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications) and enable **Message Content Intent** under **Bot**.
2. Install the bot in your server with the `bot` scope. Give it **View Channel** and **Send Messages** in the text channel and **Connect** and **Speak** in the voice channel.
3. Clone the repository and start the bot.

   ```bash
   git clone https://github.com/mangoz34/Amane-Discord-Bot.git
   cd Amane-Discord-Bot
   npm ci
   cp .env.example .env
   # Set DISCORD_TOKEN in .env before starting.
   npm start
   ```

`BOT_PREFIX` defaults to `!!`. Set `MINECRAFT_SERVER` if you want the bot to reply to the exact message `Minecraft` with your server address. Existing deployments can migrate the bot token from `token.json` to `DISCORD_TOKEN` and launch with `npm start`. The same command works on EC2 when the instance is running Node.js and has both audio tools on the service account's `PATH`.

## Commands

Join a normal voice channel and run `!!join` before playing music. Playback controls require you to be in Amane's voice channel. You can view the queue from a text channel in the same server.

| Command | What it does |
| --- | --- |
| `!!join` | Join your voice channel |
| `!!play <YouTube URL>` | Play or queue a single video |
| `!!queue` | Show the current track and up to 20 waiting tracks |
| `!!pause` | Pause playback |
| `!!resume` | Resume playback |
| `!!skip` | Advance to the next track |
| `!!leave` | Disconnect and clear the server's queue |

## Development

- `src/index.js` handles Discord commands, permissions, and voice connections.
- `src/music-session.js` owns playback and track order for each server.
- `src/youtube.js` resolves video titles and pipes yt-dlp audio through FFmpeg to Discord voice.

Run `npm test` on Linux or macOS with FFmpeg installed. The tests exercise queue order, cancellation, and failure recovery, and pass synthetic audio through FFmpeg to verify the Ogg Opus output. They run without a bot token or access to YouTube.
