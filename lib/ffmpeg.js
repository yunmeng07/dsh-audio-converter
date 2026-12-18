import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runProcess } from './process.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = path.resolve(HERE, '..');

/** Find a usable FFmpeg: explicit config, environment, bundled binary, then PATH. */
export function resolveFfmpeg(configuredPath) {
  const candidates = [];
  if (typeof configuredPath === 'string' && configuredPath.trim()) {
    candidates.push(path.resolve(configuredPath.trim()));
  }
  if (process.env.FFMPEG_PATH) candidates.push(path.resolve(process.env.FFMPEG_PATH));
  candidates.push(path.join(PLUGIN_ROOT, 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'));
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    } catch { /* try next */ }
  }
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

function friendlySpawnFailure(error, ffmpegPath) {
  if (error && error.code === 'ENOENT') {
    return new Error(`找不到 FFmpeg（${ffmpegPath}）。请安装 FFmpeg 并将其加入 PATH，或在插件配置里设置 ffmpegPath。`);
  }
  return error;
}

function tailText(buffer, limit = 600) {
  const text = buffer.toString('utf8').replace(/\r/g, '').trim();
  return text.length > limit ? text.slice(-limit) : text;
}

const LOSSY_OUTPUTS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma']);

const TRANSCODE_ARGS = {
  mp3: (bitrate) => ['-c:a', 'libmp3lame', '-b:a', `${bitrate}k`, '-ar', '44100', '-ac', '2', '-id3v2_version', '3', '-write_id3v1', '0'],
  m4a: (bitrate) => ['-c:a', 'aac', '-b:a', `${bitrate}k`, '-ar', '44100', '-ac', '2', '-movflags', '+faststart'],
  aac: (bitrate) => ['-c:a', 'aac', '-b:a', `${bitrate}k`, '-ar', '44100', '-ac', '2', '-f', 'adts'],
  ogg: (bitrate) => ['-c:a', 'libvorbis', '-b:a', `${bitrate}k`, '-ar', '44100', '-ac', '2'],
  opus: (bitrate) => ['-c:a', 'libopus', '-b:a', `${bitrate}k`, '-ar', '48000', '-ac', '2'],
  wma: (bitrate) => ['-c:a', 'wmav2', '-b:a', `${bitrate}k`, '-ar', '44100', '-ac', '2'],
  wav: () => ['-c:a', 'pcm_s16le', '-ac', '2'],
  flac: () => ['-c:a', 'flac', '-compression_level', '5', '-ac', '2'],
};

/** Transcode source audio to the requested container/codec. */
export async function transcodeToFile(options) {
  const { ffmpegPath, source, output, format, bitrateKbps = 320, signal, timeoutMs = 15 * 60 * 1000 } = options;
  const codecArgs = TRANSCODE_ARGS[format];
  if (!codecArgs) throw new Error(`不支持的输出格式：${format}`);
  const args = [
    '-y', '-nostdin', '-hide_banner', '-loglevel', 'error',
    '-i', source,
    '-map', '0:a:0', '-map_metadata', '0',
    '-vn', '-sn', '-dn',
    ...codecArgs(bitrateKbps),
    output,
  ];
  let result;
  try {
    result = await runProcess(ffmpegPath, args, { signal, timeoutMs });
  } catch (error) {
    throw friendlySpawnFailure(error, ffmpegPath);
  }
  if (result.code !== 0) {
    const detail = tailText(result.stderr);
    throw new Error(`FFmpeg 转码失败${detail ? `：${detail}` : ''}`);
  }
  try {
    if (fs.statSync(output).size <= 1024) throw new Error('输出文件为空');
  } catch (error) {
    if (error && /输出文件为空/.test(error.message)) throw error;
    throw new Error('FFmpeg 没有生成输出文件');
  }
  return { format, bitrateKbps: LOSSY_OUTPUTS.has(format) ? bitrateKbps : undefined };
}

/**
 * Fully decode the output and require a clean FFmpeg run. A file that only has
 * a valid-looking header but broken audio will fail here.
 */
export async function verifyPlayable(filePath, ffmpegPath, options = {}) {
  const { signal, timeoutMs = 15 * 60 * 1000 } = options;
  const args = [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-xerror',
    '-i', filePath,
    '-map', '0:a:0', '-f', 'null', '-',
  ];
  let result;
  try {
    result = await runProcess(ffmpegPath, args, { signal, timeoutMs });
  } catch (error) {
    throw friendlySpawnFailure(error, ffmpegPath);
  }
  const detail = tailText(result.stderr, 400);
  if (result.code !== 0 || detail) {
    throw new Error(`输出未通过完整解码校验${detail ? `：${detail}` : ''}`);
  }
  return true;
}

/** Best-effort technical summary for the UI and tool result. */
export async function probeMedia(filePath, ffmpegPath, options = {}) {
  const { signal, timeoutMs = 60000 } = options;
  let result;
  try {
    result = await runProcess(ffmpegPath, ['-nostdin', '-hide_banner', '-i', filePath], { signal, timeoutMs });
  } catch {
    return null;
  }
  const text = result.stderr.toString('utf8');
  const info = {};
  const duration = text.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (duration) {
    info.durationSec = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
  }
  const audio = text.match(/Audio:\s*([^,\n]+),\s*(\d+)\s*Hz,\s*([^,\n]+)/);
  if (audio) {
    info.codec = audio[1].trim();
    info.sampleRate = Number(audio[2]);
    info.channels = audio[3].trim();
  }
  const bitrate = text.match(/bitrate:\s*(\d+)\s*kb\/s/);
  if (bitrate) info.bitrateKbps = Number(bitrate[1]);
  return Object.keys(info).length ? info : null;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
