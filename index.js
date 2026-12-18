import fsp from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { runConversion, formatOutcome, lookupPlayable } from './lib/convert.js';

export const name = 'audio-converter';
export const inject = ['tools'];

export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const wait = Number(source.authWaitMs);
  return {
    autoStartQQMusic: source.autoStartQQMusic !== false,
    authWaitMs: Number.isFinite(wait) && wait > 0 ? Math.min(Math.round(wait), 120000) : 30000,
    ffmpegPath: typeof source.ffmpegPath === 'string' ? source.ffmpegPath.trim() : '',
    qqmusicPath: typeof source.qqmusicPath === 'string' ? source.qqmusicPath.trim() : '',
    jooxUuid: typeof source.jooxUuid === 'string' ? source.jooxUuid.trim() : '',
  };
}

const INPUT_DESCRIPTION = 'Absolute path to an encrypted audio file, an ordinary audio file, or a folder of audio files. Supported encrypted formats include QQ Music (.mflac/.mgg/.mmp4/.qmc*/.tkm), NetEase Cloud Music (.ncm/.uc), Kugou (.kgm/.kgma/.vpr; .kgg v5 is not supported), Kuwo (.kwm), Xiami (.xm), Ximalaya (.x2m/.x3m), Migu (.mg3d), and JOOX (.ofl_en). Ordinary MP3/FLAC/WAV/M4A/AAC/OGG/Opus/WMA/AIFF/APE/WavPack files are also accepted. Folders are scanned recursively for supported encrypted and ordinary audio files.';

export function createConverterTool(config) {
  return {
    name: 'convert_encrypted_audio',
    description: [
      'Convert encrypted or ordinary audio into a playable file in a chosen format.',
      'QQ Music: QMC2 musicex/legacy QTag/QMC2-v1 and QMC1 (including .qmc4/.qmc6/.qmc8/.tkm). NetEase Cloud Music: NCM and UC cache. Kugou: KGM/KGMA/VPR versions 1-4 (KGG v5 is not supported). Kuwo: KWM. Xiami: XM. Ximalaya: X2M/X3M. Migu: MG3D keyless. JOOX: OFL_EN V4, which needs the 32-character JOOX install UUID. Ordinary audio input is also accepted, and folder batches include ordinary audio alongside encrypted files.',
      'Only QQ Music musicex needs an ekey from a logged-in Windows QQ Music client; JOOX OFL_EN needs the install UUID. The other formats are decrypted offline.',
      'Every output is fully decoded with FFmpeg to verify it is playable. Source files stay unchanged and existing files are never overwritten.',
    ].join(' '),
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: INPUT_DESCRIPTION },
        output_format: {
          type: 'string',
          enum: ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'original'],
          description: 'Output format. mp3 is the most compatible for car stereos; flac/wav are lossless; m4a is AAC in MP4; aac is ADTS AAC; ogg is Vorbis; opus is Ogg Opus; wma is Windows Media Audio; original does not re-encode: encrypted files are decrypted only, ordinary files are copied or reused unchanged.',
        },
        output_dir: {
          type: 'string',
          description: 'Optional output folder. Defaults to each input file\'s folder. Relative paths resolve against the process working directory.',
        },
        bitrate_kbps: {
          type: 'integer',
          description: 'Bitrate for lossy formats (mp3, m4a, aac, ogg, opus, wma): 64–320 kbps. Defaults to 320. Ignored for flac, wav and original.',
        },
        joox_uuid: {
          type: 'string',
          description: 'Optional 32-character JOOX install UUID, required only for .ofl_en files. Can also be set as plugin config jooxUuid or environment DSH_JOOX_UUID.',
        },
      },
      required: ['input', 'output_format'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args, exec) {
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error('参数必须是对象。');
      }
      const allowed = new Set(['input', 'output_format', 'output_dir', 'bitrate_kbps', 'joox_uuid']);
      for (const key of Object.keys(args)) {
        if (!allowed.has(key)) throw new Error(`未知参数：${key}`);
      }
      if (typeof args.input !== 'string' || !args.input.trim()) throw new Error('input 必须是非空的文件或文件夹路径。');
      if (typeof args.output_format !== 'string') throw new Error('output_format 必须是 mp3、flac、wav、m4a、aac、ogg、opus、wma 或 original。');
      if (args.output_dir !== undefined && (typeof args.output_dir !== 'string' || !args.output_dir.trim())) {
        throw new Error('output_dir 必须是非空字符串（省略则输出到源文件目录）。');
      }
      if (args.bitrate_kbps !== undefined) {
        if (typeof args.bitrate_kbps !== 'number' || !Number.isInteger(args.bitrate_kbps) || args.bitrate_kbps < 64 || args.bitrate_kbps > 320) {
          throw new Error('bitrate_kbps 必须是 64 到 320 之间的整数。');
        }
      }
      if (args.joox_uuid !== undefined && (typeof args.joox_uuid !== 'string' || !args.joox_uuid.trim())) {
        throw new Error('joox_uuid 必须是非空的 32 位字符串（仅 JOOX .ofl_en 需要）。');
      }
      const outcome = await runConversion(args, { config, signal: exec?.signal });
      if (outcome.failureCount === outcome.results.length) {
        throw new Error(formatOutcome(outcome));
      }
      return formatOutcome(outcome);
    },
  };
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readRequestBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        // Keep draining instead of destroying the request socket, so the 413
        // response can still reach the client.
        reject(Object.assign(new Error('请求体过大。'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (origin === 'null') return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'app:' || parsed.protocol === 'file:') return true;
    return parsed.host === req.headers.host;
  } catch {
    return false;
  }
}

const MIME_TYPES = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wma: 'audio/x-ms-wma',
  ape: 'audio/x-ape',
  aiff: 'audio/aiff',
  wv: 'audio/x-wavpack',
};

function publicResult(result) {
  if (!result.ok) return { ok: false, input: result.input, error: result.error };
  return {
    ok: true,
    input: result.input,
    output: result.output,
    format: result.format,
    sourceFormat: result.sourceFormat,
    encrypted: result.encrypted,
    verified: result.verified,
    sizeBytes: result.sizeBytes,
    bitrateKbps: result.bitrateKbps,
    durationSec: result.media?.durationSec ?? null,
    sampleRate: result.media?.sampleRate ?? null,
    channels: result.media?.channels ?? null,
    playId: result.playId,
  };
}

async function handleConvert(req, res, config) {
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' });
    res.end('Method Not Allowed');
    return;
  }
  if (!isAllowedOrigin(req)) {
    sendJson(res, 403, { ok: false, error: '跨源请求被拒绝。' });
    return;
  }
  // Cross-site browsers cannot add this header without a CORS preflight, and a
  // preflight never succeeds because no CORS headers are returned. It also
  // blocks sendBeacon/form CSRF, including requests from opaque (Origin: null)
  // iframes that can send text/plain or Blob payloads.
  if (req.headers['x-dsh-audio-converter'] !== '1') {
    sendJson(res, 403, { ok: false, error: '缺少转换请求标记，请求被拒绝。' });
    return;
  }
  // Requiring a JSON media type is defense in depth against "simple"
  // cross-site form/no-cors POST bodies.
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    sendJson(res, 415, { ok: false, error: '请求必须使用 application/json。' });
    return;
  }
  const controller = new AbortController();
  let clientGone = false;
  const onClientGone = () => {
    if (res.writableEnded) return;
    clientGone = true;
    controller.abort();
  };
  req.on('aborted', onClientGone);
  res.on('close', onClientGone);
  try {
    const raw = await readRequestBody(req);
    let body;
    try {
      body = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      if (!clientGone && !res.writableEnded && !res.destroyed) {
        sendJson(res, 400, { ok: false, error: '请求体不是有效的 JSON。' });
      }
      return;
    }
    const outcome = await runConversion({
      input: body.input,
      output_format: body.output_format,
      output_dir: body.output_dir,
      bitrate_kbps: body.bitrate_kbps,
      joox_uuid: body.joox_uuid,
    }, { config, signal: controller.signal });
    if (clientGone || res.writableEnded || res.destroyed) return;
    const payload = {
      ok: outcome.failureCount === 0,
      partial: outcome.successCount > 0 && outcome.failureCount > 0,
      successCount: outcome.successCount,
      failureCount: outcome.failureCount,
      results: outcome.results.map(publicResult),
    };
    if (outcome.successCount === 0) payload.error = outcome.results[0]?.error || '转换失败。';
    sendJson(res, 200, payload);
  } catch (error) {
    if (clientGone || res.writableEnded || res.destroyed) return;
    if (error?.name === 'AbortError') {
      sendJson(res, 499, { ok: false, error: '转换已取消。' });
      return;
    }
    const status = error?.statusCode || 400;
    sendJson(res, status, { ok: false, error: error?.message || String(error) });
  } finally {
    req.removeListener('aborted', onClientGone);
    res.removeListener('close', onClientGone);
  }
}

async function handlePlay(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }
  let url;
  try {
    url = new URL(req.url || '/', 'http://localhost');
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const entry = lookupPlayable(url.searchParams.get('id'));
  if (!entry) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('播放链接不存在或已过期，请重新转换。');
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(entry.path);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('输出文件已不存在。');
    return;
  }
  const total = stat.size;
  const mime = MIME_TYPES[entry.format] || 'application/octet-stream';
  const commonHeaders = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  const range = req.headers.range;
  let start = 0;
  let end = total - 1;
  let partial = false;
  if (typeof range === 'string' && range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    const [, startText, endText] = match;
    if (startText === '' && endText === '') {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    if (startText === '') {
      const suffix = Number(endText);
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(startText);
      end = endText === '' ? total - 1 : Math.min(Number(endText), total - 1);
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }
    partial = true;
  }
  const headers = {
    ...commonHeaders,
    'Content-Length': end - start + 1,
  };
  if (partial) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
  res.writeHead(partial ? 206 : 200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(entry.path, { start, end });
  stream.on('error', () => {
    try { res.destroy(); } catch { /* already closed */ }
  });
  stream.pipe(res);
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig);
  ctx.tools.register(createConverterTool(config));

  // The converter tool works without a web server; the page/playback routes are optional.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(
        () => webCtx.webServer.register({
          kind: 'exact',
          path: '/audio-converter/convert',
          handler: (req, res) => handleConvert(req, res, config),
        }),
        'audio-converter convert route',
      );
      webCtx.effect(
        () => webCtx.webServer.register({
          kind: 'exact',
          path: '/audio-converter/play',
          handler: handlePlay,
        }),
        'audio-converter playback route',
      );
    });
  }
}
