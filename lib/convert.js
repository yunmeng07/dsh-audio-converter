import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  OUTPUT_FORMATS,
  inspectEncryptedInput,
  isEncryptedFileName,
  isPlainAudioFileName,
  qmc1Decrypt,
  decryptQmc2WithEkey,
  detectFormat,
} from './qmc.js';
import { decryptNcm } from './ncm.js';
import { decryptKgm } from './kgm.js';
import { decryptKwm } from './kwm.js';
import { decryptUc } from './uc.js';
import { decryptXiami } from './xiami.js';
import { decryptXimalaya } from './ximalaya.js';
import { decryptMigu } from './migu.js';
import { decryptJoox } from './joox.js';
import { fetchEkey } from './ekey.js';
import {
  resolveFfmpeg,
  transcodeToFile,
  verifyPlayable,
  probeMedia,
  formatDuration,
} from './ffmpeg.js';
import { AbortError } from './process.js';

const MAX_BATCH_FILES = 200;
const MAX_ENCRYPTED_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_PLAYABLE_ENTRIES = 1000;
const FORMAT_EXTENSION = {
  mp3: 'mp3', flac: 'flac', wav: 'wav', m4a: 'm4a', aac: 'aac',
  ogg: 'ogg', opus: 'opus', wma: 'wma',
  ape: 'ape', aiff: 'aiff', wv: 'wv',
};
const LOSSY_FORMATS = new Set(['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wma']);

const playable = new Map();

/** Remember a converted file so the UI route can stream it. */
export function registerPlayable(filePath, format) {
  const id = crypto.randomBytes(12).toString('hex');
  playable.set(id, { path: filePath, format, at: Date.now() });
  while (playable.size > MAX_PLAYABLE_ENTRIES) {
    const first = playable.keys().next().value;
    playable.delete(first);
  }
  return id;
}

export function lookupPlayable(id) {
  if (typeof id !== 'string') return null;
  return playable.get(id) || null;
}

function cleanError(error) {
  const text = error && typeof error.message === 'string' ? error.message : String(error);
  return text.length > 800 ? `${text.slice(0, 800)}…` : text;
}

function stripOuterQuotes(value) {
  let text = String(value ?? '').trim();
  if (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      text = text.slice(1, -1).trim();
    }
  }
  return text;
}

function normalizeBitrate(value) {
  if (value === undefined || value === null || value === '') return 320;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 64 || n > 320) {
    throw new Error('bitrate_kbps 必须是 64 到 320 之间的整数。');
  }
  return n;
}

async function collectSupportedFiles(rootDir, options = {}) {
  const { signal, includePlainAudio = true, excludeDir = null } = options;
  const found = [];
  const excluded = excludeDir ? path.resolve(excludeDir).toLowerCase() : null;
  async function walk(dir, depth) {
    if (depth > 10) return;
    if (signal?.aborted) throw new AbortError();
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch (error) {
      throw new Error(`无法读取文件夹 ${dir}：${error.message}`);
    }
    for (const entry of entries) {
      if (signal?.aborted) throw new AbortError();
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.dsh-audio-')) continue;
        if (excluded && path.resolve(full).toLowerCase() === excluded) continue;
        await walk(full, depth + 1);
      } else if (
        entry.isFile() &&
        (isEncryptedFileName(entry.name) || (includePlainAudio && isPlainAudioFileName(entry.name)))
      ) {
        if (found.length >= MAX_BATCH_FILES) {
          throw new Error(`文件夹内需要处理的音频文件超过 ${MAX_BATCH_FILES} 个，请选择更小的文件夹分批处理。`);
        }
        found.push(full);
      }
    }
  }
  await walk(rootDir, 0);
  found.sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return found;
}

async function outputDirectoryFor(file, inputRoot, outputBase) {
  if (!outputBase) return path.dirname(file);
  if (inputRoot) {
    const relative = path.relative(inputRoot, file);
    const relativeDir = path.dirname(relative);
    if (relativeDir && relativeDir !== '.') return path.join(outputBase, relativeDir);
  }
  return outputBase;
}

async function uniqueOutputPath(dir, stem, extension, reserved) {
  const build = (suffix) => path.join(dir, `${stem}${suffix}.${extension}`);
  let candidate = build('');
  if (!reserved.has(candidate)) {
    try { await fsp.access(candidate); } catch { reserved.add(candidate); return candidate; }
  }
  for (let i = 1; i < 10000; i++) {
    candidate = build(` (${i})`);
    if (reserved.has(candidate)) continue;
    try { await fsp.access(candidate); } catch { reserved.add(candidate); return candidate; }
  }
  throw new Error('无法生成不重复的输出文件名。');
}

function extensionForFormat(format) {
  if (format === 'm4a') return 'm4a';
  if (format === 'original') return null;
  return FORMAT_EXTENSION[format] || format;
}

function verifyExpectedFormat(actual, expected) {
  if (!actual || actual === 'bin') throw new Error('解密结果不是可识别的音频，可能是密钥不匹配或文件损坏。');
  if (expected && actual !== expected) {
    throw new Error(`解密后的格式与预期不符（预期 ${expected}，实际 ${actual}），可能是密钥不匹配或文件损坏。`);
  }
}

async function decryptSource(file, classification, config, signal, jooxUuid) {
  if (classification.type === 'plain') {
    return { plain: true, sourceFormat: classification.format, buffer: null };
  }
  const supported = new Set(['qmc1', 'qmc2', 'ncm', 'kgm', 'kwm', 'uc', 'xiami', 'x2m', 'x3m', 'mg3d', 'joox']);
  if (!supported.has(classification.type)) {
    if (classification.type === 'unsupported-encrypted') {
      throw new Error('这是不支持的加密版本，或文件头/尾结构不符合受支持格式（QQ 音乐、网易云 NCM/UC、酷狗 KGM/VPR、酷我 KWM、虾米 XM、喜马拉雅 X2M/X3M、咪咕 MG3D、JOOX OFL_EN）。请确认文件完整且为受支持的下载版本。');
    }
    throw new Error('不支持的文件格式。支持 QQ 音乐、网易云音乐、酷狗音乐、酷我音乐的加密音频，以及常见普通音频文件。');
  }

  const data = await fsp.readFile(file, { signal });
  if (data.length > MAX_ENCRYPTED_FILE_BYTES) throw new Error('文件过大，超过当前单个加密文件的处理上限。');
  let audio;
  let expectedFormat = classification.expectedFormat || null;

  if (classification.type === 'qmc1' || classification.type === 'qmc2') {
    const audioLength = classification.audioLength;
    if (audioLength <= 0 || audioLength > data.length) {
      throw new Error('加密音频部分长度异常，文件可能不完整。');
    }
    audio = data.subarray(0, audioLength);
    if (classification.type === 'qmc1') {
      qmc1Decrypt(audio);
    } else {
      let ekey;
      if (classification.variant === 'musicex') {
        ekey = await fetchEkey({
          mid: classification.footer.mid,
          filename: classification.footer.filename,
          config,
          signal,
        });
      } else {
        ekey = classification.ekey;
      }
      if (!ekey) throw new Error('缺少解密密钥。');
      decryptQmc2WithEkey(audio, ekey);
    }
  } else if (classification.type === 'ncm') {
    audio = decryptNcm(data);
    expectedFormat = null;
  } else if (classification.type === 'kgm') {
    audio = decryptKgm(data);
    expectedFormat = null;
  } else if (classification.type === 'kwm') {
    audio = decryptKwm(data);
    expectedFormat = null;
  } else if (classification.type === 'uc') {
    audio = decryptUc(data);
    expectedFormat = null;
  } else if (classification.type === 'xiami') {
    audio = decryptXiami(data);
    expectedFormat = null;
  } else if (classification.type === 'x2m' || classification.type === 'x3m') {
    audio = decryptXimalaya(data, classification.type);
    expectedFormat = null;
  } else if (classification.type === 'mg3d') {
    audio = decryptMigu(data);
    expectedFormat = null;
  } else if (classification.type === 'joox') {
    audio = decryptJoox(data, jooxUuid);
    expectedFormat = null;
  }

  const sourceFormat = detectFormat(audio);
  verifyExpectedFormat(sourceFormat, expectedFormat);
  return { plain: false, sourceFormat, buffer: audio };
}

async function convertOneFile(options) {
  const { file, inputRoot, outputBase, outputFormat, bitrateKbps, config, ffmpegPath, signal, reserved, jooxUuid } = options;
  const classification = inspectEncryptedInput(file);
  if (classification.type === 'plain' && classification.format === 'bin') {
    throw new Error('无法识别这个文件的音频格式。');
  }

  const decrypted = classification.type === 'plain'
    ? { plain: true, sourceFormat: classification.format, buffer: null }
    : await decryptSource(file, classification, config, signal, jooxUuid);
  const sourceFormat = decrypted.sourceFormat;
  const targetFormat = outputFormat === 'original' ? sourceFormat : outputFormat;
  if (!FORMAT_EXTENSION[targetFormat]) {
    throw new Error(`解密结果为 ${sourceFormat}，无法按 original 直接输出。`);
  }

  const outputDir = await outputDirectoryFor(file, inputRoot, outputBase);
  const sourceExtension = path.extname(file).slice(1).toLowerCase();
  const targetExtension = classification.type === 'plain' && outputFormat === 'original'
    ? (sourceExtension || extensionForFormat(targetFormat))
    : extensionForFormat(targetFormat);
  const copyPlain = classification.type === 'plain' &&
    (outputFormat === 'original' || sourceExtension === targetExtension);

  // A plain file that is already in the requested format needs no re-encoding.
  // With an in-place output path there is nothing to write; otherwise it is
  // copied byte for byte into the output folder.
  if (copyPlain && path.resolve(outputDir) === path.resolve(path.dirname(file))) {
    await verifyPlayable(file, ffmpegPath, { signal });
    const stat = await fsp.stat(file);
    const media = await probeMedia(file, ffmpegPath, { signal }).catch(() => null);
    const playId = registerPlayable(file, targetFormat);
    return {
      ok: true,
      input: file,
      output: file,
      format: targetFormat,
      targetFormat,
      sourceFormat,
      encrypted: false,
      verified: true,
      sizeBytes: stat.size,
      bitrateKbps: LOSSY_FORMATS.has(targetFormat) && Number.isFinite(media?.bitrateKbps)
        ? media.bitrateKbps
        : undefined,
      playId,
      media,
    };
  }

  await fsp.mkdir(outputDir, { recursive: true });
  const tmpDir = await fsp.mkdtemp(path.join(outputDir, '.dsh-audio-'));
  const stem = path.basename(file, path.extname(file));
  let reservedPath = null;
  let tmpOutput = null;
  try {
    let sourcePath;
    if (decrypted.plain) {
      sourcePath = file;
    } else {
      sourcePath = path.join(tmpDir, `source.${extensionForFormat(sourceFormat)}`);
      await fsp.writeFile(sourcePath, decrypted.buffer);
    }

    if (outputFormat === 'original' && !decrypted.plain) {
      tmpOutput = path.join(tmpDir, `result.${extensionForFormat(sourceFormat)}`);
      await fsp.writeFile(tmpOutput, decrypted.buffer);
    } else if (copyPlain) {
      tmpOutput = path.join(tmpDir, `result.${targetExtension}`);
      await fsp.copyFile(file, tmpOutput);
    } else {
      tmpOutput = path.join(tmpDir, `result.${targetExtension}`);
      await transcodeToFile({
        ffmpegPath,
        source: sourcePath,
        output: tmpOutput,
        format: targetFormat,
        bitrateKbps,
        signal,
      });
    }

    await verifyPlayable(tmpOutput, ffmpegPath, { signal });
    reservedPath = await uniqueOutputPath(outputDir, stem, targetExtension, reserved);
    await fsp.rename(tmpOutput, reservedPath);
    tmpOutput = null;

    const stat = await fsp.stat(reservedPath);
    const media = await probeMedia(reservedPath, ffmpegPath, { signal }).catch(() => null);
    const playId = registerPlayable(reservedPath, targetFormat);
    return {
      ok: true,
      input: file,
      output: reservedPath,
      format: targetFormat,
      targetFormat,
      sourceFormat,
      encrypted: !decrypted.plain,
      verified: true,
      sizeBytes: stat.size,
      bitrateKbps: LOSSY_FORMATS.has(targetFormat)
        ? (copyPlain
          ? (Number.isFinite(media?.bitrateKbps) ? media.bitrateKbps : undefined)
          : bitrateKbps)
        : undefined,
      playId,
      media,
    };
  } catch (error) {
    if (reservedPath) reserved.delete(reservedPath);
    throw error;
  } finally {
    try { await fsp.rm(tmpDir, { recursive: true, force: true }); } catch { /* best-effort cleanup */ }
  }
}

/**
 * Convert one encrypted/audio file or every encrypted file in a folder.
 * Returns structured results; individual file failures do not abort a batch.
 */
export async function runConversion(options, runtime = {}) {
  const config = runtime.config || {};
  const signal = runtime.signal;
  if (!options || typeof options.input !== 'string' || !stripOuterQuotes(options.input)) {
    throw new Error('请提供要转换的音频文件或文件夹路径。');
  }
  const outputFormat = options.output_format === undefined ? 'mp3' : String(options.output_format);
  if (!OUTPUT_FORMATS.includes(outputFormat)) {
    throw new Error(`不支持的输出格式：${outputFormat}。可选：${OUTPUT_FORMATS.join('、')}。`);
  }
  const bitrateKbps = normalizeBitrate(options.bitrate_kbps);
  const jooxUuid = stripOuterQuotes(options.joox_uuid || config.jooxUuid || process.env.DSH_JOOX_UUID || '');
  const inputPath = path.resolve(stripOuterQuotes(options.input));
  let stat;
  try {
    stat = await fsp.stat(inputPath);
  } catch {
    throw new Error(`找不到输入路径：${inputPath}`);
  }

  const outputBaseText = options.output_dir && String(options.output_dir).trim()
    ? stripOuterQuotes(options.output_dir)
    : '';
  const outputBase = outputBaseText ? path.resolve(outputBaseText) : null;

  let files;
  let inputRoot = null;
  if (stat.isDirectory()) {
    inputRoot = inputPath;
    // Never re-convert files from a previous run that live in a nested output
    // directory. An output path equal to the input root cannot be distinguished
    // from source files and is therefore not excluded.
    let excludeDir = null;
    if (outputBase) {
      const relative = path.relative(inputPath, outputBase);
      if (relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
        excludeDir = outputBase;
      }
    }
    files = await collectSupportedFiles(inputPath, { signal, includePlainAudio: true, excludeDir });
    if (files.length === 0) {
      throw new Error('这个文件夹里没有找到可处理的音频文件（支持加密格式以及 MP3、FLAC、WAV、M4A、AAC、OGG、Opus、WMA、AIFF、APE、WavPack 等普通音频）。');
    }
  } else if (stat.isFile()) {
    files = [inputPath];
  } else {
    throw new Error('输入路径不是普通文件或文件夹。');
  }
  const ffmpegPath = resolveFfmpeg(config.ffmpegPath);
  const reserved = new Set();
  const results = [];

  for (const file of files) {
    if (signal?.aborted) throw new AbortError();
    try {
      const result = await convertOneFile({
        file,
        inputRoot,
        outputBase,
        outputFormat,
        bitrateKbps,
        config,
        ffmpegPath,
        signal,
        reserved,
        jooxUuid,
      });
      results.push(result);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      results.push({ ok: false, input: file, error: cleanError(error) });
    }
  }

  const successCount = results.filter((r) => r.ok).length;
  const failureCount = results.length - successCount;
  return {
    ok: failureCount === 0,
    inputPath,
    outputFormat,
    results,
    successCount,
    failureCount,
  };
}

function formatLabel(result) {
  if (result.format === 'original') return `原始格式（${String(result.sourceFormat || '').toUpperCase()}）`;
  const upper = String(result.format || '').toUpperCase();
  if (LOSSY_FORMATS.has(result.format)) return `${upper} ${result.bitrateKbps || 320} kbps`;
  if (result.format === 'flac') return 'FLAC 无损';
  if (result.format === 'wav') return 'WAV PCM 无损';
  return upper;
}

function sizeText(bytes) {
  if (!Number.isFinite(bytes)) return '';
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** Human/agent-readable summary of a runConversion() result (bounded for large batches). */
export function formatOutcome(outcome) {
  const lines = [];
  const total = outcome.results.length;
  const okResults = outcome.results.filter((r) => r.ok);
  const failedResults = outcome.results.filter((r) => !r.ok);
  const MAX_LISTED = 30;
  if (outcome.successCount === total) lines.push(`转换完成：${total} 个文件全部通过完整解码校验。`);
  else if (outcome.successCount > 0) lines.push(`转换完成：成功 ${outcome.successCount} 个，失败 ${outcome.failureCount} 个。`);
  else lines.push(`转换失败：${outcome.failureCount} 个文件均未处理成功。`);
  for (const result of okResults.slice(0, MAX_LISTED)) {
    const details = [
      formatLabel(result),
      formatDuration(result.media?.durationSec),
      sizeText(result.sizeBytes),
      '可播放校验通过',
    ].filter(Boolean).join(' · ');
    lines.push(`✓ ${result.input} → ${result.output}（${details}）`);
  }
  if (okResults.length > MAX_LISTED) {
    lines.push(`… 另有 ${okResults.length - MAX_LISTED} 个成功结果未逐条列出。`);
  }
  for (const result of failedResults.slice(0, MAX_LISTED)) {
    lines.push(`✗ ${result.input}：${result.error}`);
  }
  if (failedResults.length > MAX_LISTED) {
    lines.push(`… 另有 ${failedResults.length - MAX_LISTED} 个失败项未逐条列出。`);
  }
  if (outcome.successCount > 0) lines.push('原始文件未改动，已有文件未被覆盖。');
  return lines.join('\n');
}

export function sanitizeError(text) {
  return cleanError(text);
}
