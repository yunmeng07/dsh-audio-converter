import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { apply } from '../index.js';
import { runConversion } from '../lib/convert.js';
import { qmc1Decrypt } from '../lib/qmc.js';
import { resolveFfmpeg } from '../lib/ffmpeg.js';
import { runProcess } from '../lib/process.js';

const ffmpeg = resolveFfmpeg('');
const probe = spawnSync(ffmpeg, ['-version'], { stdio: 'ignore' });
const ffmpegAvailable = !probe.error && probe.status === 0;

function makeWav({ seconds = 0.3, sampleRate = 8000, frequency = 440 } = {}) {
  const sampleCount = Math.floor(seconds * sampleRate);
  const data = Buffer.alloc(sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    const value = Math.round(0.2 * 32767 * Math.sin((2 * Math.PI * frequency * i) / sampleRate));
    data.writeInt16LE(value, i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

class CaptureRes extends Writable {
  constructor() {
    super();
    this.chunks = [];
    this.statusCode = 200;
    this.headers = {};
  }
  _write(chunk, encoding, callback) {
    this.chunks.push(Buffer.from(chunk));
    callback();
  }
  writeHead(status, headers) {
    this.statusCode = status;
    this.headers = headers || {};
    return this;
  }
}

function callRoute(handler, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(body, 'utf8')]);
    req.method = method;
    req.url = url;
    req.headers = headers;
    const res = new CaptureRes();
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('route timed out'));
      }
    }, 30000);
    res.on('finish', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(res.chunks) });
      }
    });
    res.on('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    Promise.resolve(handler(req, res)).catch((error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
  });
}

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

test('FFmpeg conversion, QMC1, tool, and HTTP routes', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  // Keep FFmpeg outputs inside the repository: some sandboxed environments
  // deny child processes write access to the OS temp directory.
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'integration-'));
  try {
    const wavPath = path.join(tmp, 'input.wav');
    await fs.writeFile(wavPath, makeWav());
    const outDir = path.join(tmp, 'out');
    const playbackIds = new Map();

    for (const format of ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma']) {
      const outcome = await runConversion({
        input: wavPath,
        output_format: format,
        output_dir: outDir,
        bitrate_kbps: 128,
      }, { config: {} });
      assert.equal(outcome.ok, true, `convert to ${format}`);
      const result = outcome.results[0];
      assert.equal(result.verified, true);
      assert.equal(result.format, format);
      await fs.access(result.output);
      playbackIds.set(format, result.playId);
    }

    // Windows "Copy as path" quotes for both input and output directory.
    const quoted = await runConversion({
      input: `"${wavPath}"`,
      output_format: 'mp3',
      output_dir: `"${outDir}"`,
      bitrate_kbps: 128,
    }, { config: {} });
    assert.equal(quoted.ok, true);

    // QMC1: create a FLAC fixture, XOR-encrypt it with the QMC1 cipher, and
    // verify decrypt-only output matches the plain fixture byte for byte.
    const flacFixture = path.join(tmp, 'fixture.flac');
    const encoded = await runProcess(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, '-c:a', 'flac', flacFixture,
    ], { timeoutMs: 60000 });
    assert.equal(encoded.code, 0);
    const flacBytes = await fs.readFile(flacFixture);
    const qmcBytes = Buffer.from(flacBytes);
    qmc1Decrypt(qmcBytes);
    const qmcKey = crypto.randomBytes(16);
    const qmcKeySize = Buffer.alloc(4);
    qmcKeySize.writeUInt32LE(qmcKey.length, 0);
    const qmcPath = path.join(tmp, 'fixture.qmcflac');
    await fs.writeFile(qmcPath, Buffer.concat([qmcBytes, qmcKey, qmcKeySize]));
    const qmcOutcome = await runConversion({
      input: qmcPath,
      output_format: 'original',
      output_dir: path.join(tmp, 'qmc-out'),
    }, { config: {} });
    assert.equal(qmcOutcome.ok, true);
    const qmcOutput = await fs.readFile(qmcOutcome.results[0].output);
    assert.equal(sha256(qmcOutput), sha256(flacBytes));

    const tools = [];
    const routes = [];
    apply({
      tools: {
        register(definition) { tools.push(definition); return () => {}; },
      },
      inject(names, callback) {
        assert.deepEqual(names, ['webServer']);
        callback({
          effect(fn) { return fn(); },
          webServer: {
            register(route) { routes.push(route); return () => {}; },
          },
        });
      },
    }, { autoStartQQMusic: false });

    assert.equal(tools.length, 1);
    assert.equal(tools[0].name, 'convert_encrypted_audio');
    const convertRoute = routes.find((route) => route.path === '/audio-converter/convert')?.handler;
    const playRoute = routes.find((route) => route.path === '/audio-converter/play')?.handler;
    assert.ok(convertRoute);
    assert.ok(playRoute);

    const toolText = await tools[0].execute({
      input: wavPath,
      output_format: 'wav',
      output_dir: path.join(tmp, 'tool-out'),
    }, {});
    assert.match(toolText, /校验通过/);
    await assert.rejects(
      () => tools[0].execute({ input: wavPath, output_format: 'mp3', extra: 1 }, {}),
      /未知参数/,
    );
    const originalCopy = await tools[0].execute({
      input: wavPath,
      output_format: 'original',
      output_dir: path.join(tmp, 'original-out'),
    }, {});
    assert.match(originalCopy, /转换完成|已完成|校验通过/);

    const headers = {
      host: '127.0.0.1:56758',
      origin: 'http://127.0.0.1:56758',
      'content-type': 'application/json',
      'x-dsh-audio-converter': '1',
    };
    const converted = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers,
      body: JSON.stringify({
        input: wavPath,
        output_format: 'mp3',
        output_dir: path.join(tmp, 'http-out'),
        bitrate_kbps: 128,
      }),
    });
    assert.equal(converted.status, 200);
    const payload = JSON.parse(converted.body.toString('utf8'));
    assert.equal(payload.ok, true);
    assert.equal(payload.results[0].verified, true);
    const fileBytes = await fs.readFile(payload.results[0].output);

    const range = await callRoute(playRoute, {
      method: 'GET',
      url: `/audio-converter/play?id=${encodeURIComponent(payload.results[0].playId)}`,
      headers: { host: headers.host, range: 'bytes=0-99' },
    });
    assert.equal(range.status, 206);
    assert.equal(range.headers['Content-Range'], `bytes 0-99/${fileBytes.length}`);
    assert.equal(range.body.length, 100);
    assert.deepEqual(range.body, fileBytes.subarray(0, 100));

    const head = await callRoute(playRoute, {
      method: 'HEAD',
      url: `/audio-converter/play?id=${encodeURIComponent(payload.results[0].playId)}`,
      headers: { host: headers.host },
    });
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers['Content-Length']), fileBytes.length);
    assert.equal(head.body.length, 0);

    const missing = await callRoute(playRoute, {
      method: 'GET',
      url: '/audio-converter/play?id=deadbeef',
      headers: { host: headers.host },
    });
    assert.equal(missing.status, 404);

    const mimeTypes = {
      mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', m4a: 'audio/mp4',
      aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wma: 'audio/x-ms-wma',
    };
    for (const [format, expectedMime] of Object.entries(mimeTypes)) {
      const preview = await callRoute(playRoute, {
        method: 'HEAD',
        url: `/audio-converter/play?id=${encodeURIComponent(playbackIds.get(format))}`,
        headers: { host: headers.host },
      });
      assert.equal(preview.status, 200, `preview ${format}`);
      assert.equal(preview.headers['Content-Type'], expectedMime, `MIME for ${format}`);
    }

    const crossOrigin = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers: { host: headers.host, origin: 'http://evil.example', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(crossOrigin.status, 403);

    // A simple text/plain POST (no CORS preflight) must not be accepted as JSON.
    const wrongMediaType = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers: {
        host: headers.host,
        origin: headers.origin,
        'content-type': 'text/plain',
        'x-dsh-audio-converter': '1',
      },
      body: '{}',
    });
    assert.equal(wrongMediaType.status, 415);

    // Opaque-origin iframes cannot set the custom request marker, so JSON sent
    // via sendBeacon or another simple cross-site path is rejected.
    const opaqueOrigin = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers: {
        host: headers.host,
        origin: 'null',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ input: wavPath, output_format: 'mp3' }),
    });
    assert.equal(opaqueOrigin.status, 403);

    const badJson = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers,
      body: '{not-json',
    });
    assert.equal(badJson.status, 400);

    const oversized = await callRoute(convertRoute, {
      method: 'POST',
      url: '/audio-converter/convert',
      headers,
      body: 'x'.repeat(70 * 1024),
    });
    assert.equal(oversized.status, 413);

    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      () => runConversion({
        input: wavPath,
        output_format: 'mp3',
        output_dir: path.join(tmp, 'abort-out'),
      }, { signal: controller.signal }),
      (error) => error?.name === 'AbortError',
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
    try { await fs.rmdir(testRoot); } catch { /* another test run may still be using it */ }
  }
});
