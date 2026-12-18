import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runConversion } from '../lib/convert.js';
import { resolveFfmpeg } from '../lib/ffmpeg.js';
import { runProcess } from '../lib/process.js';
import { buildNcmKeystream } from '../lib/ncm.js';
import {
  loadKugouPublicKey,
  MEND_TABLE,
  scramble,
  KGM_HEADER_LEN,
  KGM_BLOCK,
  KGM_PHASE_PERIOD,
} from '../lib/kgm.js';
import { deriveKwmMask, KWM_HEADER_LEN } from '../lib/kwm.js';
import { generateXimalayaScrambleTable } from '../lib/ximalaya.js';
import { KGM_MAGIC, VPR_MAGIC, KWM_MAGIC_1, NCM_MAGIC } from '../lib/magic.js';

const ffmpeg = resolveFfmpeg('');
const probe = spawnSync(ffmpeg, ['-version'], { stdio: 'ignore' });
const ffmpegAvailable = !probe.error && probe.status === 0;

function makeWav({ seconds = 0.3, sampleRate = 8000, frequency = 440 } = {}) {
  const sampleCount = Math.floor(seconds * sampleRate);
  const data = Buffer.alloc(sampleCount * 2);
  for (let i = 0; i < sampleCount; i++) {
    data.writeInt16LE(Math.round(0.2 * 32767 * Math.sin((2 * Math.PI * frequency * i) / sampleRate)), i * 2);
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

const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

test('runConversion pipeline decrypts NCM, KGM, VPR, and KWM fixtures', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'formats-'));
  try {
    const wavPath = path.join(tmp, 'fixture.wav');
    const flacPath = path.join(tmp, 'fixture.flac');
    await fs.writeFile(wavPath, makeWav());
    const encoded = await runProcess(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, '-c:a', 'flac', flacPath,
    ], { timeoutMs: 60000 });
    assert.equal(encoded.code, 0);
    const plainFlac = await fs.readFile(flacPath);
    const originalHash = sha256(plainFlac);
    const fixtures = [];
    const outDir = path.join(tmp, 'out');

    // NetEase NCM
    const ncmAudioKey = crypto.createHash('sha512').update('pipeline-ncm').digest();
    const coreKey = Buffer.from('687A4852416D736F356B496E62617857', 'hex');
    const aes = crypto.createCipheriv('aes-128-ecb', coreKey, null);
    const ncmKeyCipher = Buffer.concat([
      aes.update(Buffer.concat([Buffer.from('neteasecloudmusic', 'ascii'), ncmAudioKey])),
      aes.final(),
    ]);
    for (let i = 0; i < ncmKeyCipher.length; i++) ncmKeyCipher[i] ^= 0x64;
    const ncmStream = buildNcmKeystream(ncmAudioKey);
    const ncmAudio = Buffer.allocUnsafe(plainFlac.length);
    for (let i = 0; i < plainFlac.length; i++) ncmAudio[i] = plainFlac[i] ^ ncmStream[i & 0xff];
    const ncmPrefix = Buffer.alloc(10);
    NCM_MAGIC.copy(ncmPrefix, 0);
    const ncmKeyLen = Buffer.alloc(4);
    ncmKeyLen.writeUInt32LE(ncmKeyCipher.length, 0);
    const ncmZero4 = Buffer.alloc(4);
    const ncmPath = path.join(tmp, 'sample.ncm');
    await fs.writeFile(ncmPath, Buffer.concat([
      ncmPrefix, ncmKeyLen, ncmKeyCipher, ncmZero4, Buffer.alloc(5), ncmZero4, ncmZero4, ncmAudio,
    ]));
    fixtures.push({ name: 'NCM', path: ncmPath });

    // Kugou KGM / VPR
    const publicKey = loadKugouPublicKey();
    const vprMask = [0x25, 0xdf, 0xe8, 0xa6, 0x75, 0x1e, 0x75, 0x0e, 0x2f, 0x80, 0xf3, 0x2d, 0xb8, 0xb6, 0xe3, 0x11, 0x00];
    const kgmTestKey = Buffer.from(Array.from({ length: 16 }, (_, i) => (i * 17 + 3) & 0xff));
    const ownKey = Buffer.concat([kgmTestKey, Buffer.from([0])]);
    const blockCount = Math.ceil(plainFlac.length / KGM_BLOCK);
    for (const [name, magic, isVpr] of [['KGM', KGM_MAGIC, false], ['VPR', VPR_MAGIC, true]]) {
      const encrypted = Buffer.allocUnsafe(plainFlac.length);
      for (let blockIndex = 0; blockIndex < blockCount; blockIndex++) {
        const base = (blockIndex % KGM_PHASE_PERIOD) * KGM_BLOCK;
        const pubValue = publicKey[blockIndex];
        const start = blockIndex * KGM_BLOCK;
        const end = Math.min(start + KGM_BLOCK, plainFlac.length);
        for (let off = start; off < end; off++) {
          const col = off - start;
          const n = base + col;
          const xormask = scramble(pubValue ^ MEND_TABLE[n % MEND_TABLE.length]);
          const postMask = isVpr ? vprMask[off % 17] : 0;
          encrypted[off] = scramble(plainFlac[off] ^ xormask ^ postMask) ^ ownKey[n % 17];
        }
      }
      const header = Buffer.alloc(KGM_HEADER_LEN);
      magic.copy(header, 0);
      header.writeUInt32LE(KGM_HEADER_LEN, 0x10);
      header.writeUInt32LE(4, 0x14);
      kgmTestKey.copy(header, 0x1c);
      const file = path.join(tmp, `sample.${isVpr ? 'vpr' : 'kgm'}`);
      await fs.writeFile(file, Buffer.concat([header, encrypted]));
      fixtures.push({ name, path: file });
    }

    // Kuwo KWM (magic-header key layout)
    const kwmHeader = Buffer.alloc(KWM_HEADER_LEN);
    KWM_MAGIC_1.copy(kwmHeader, 0);
    kwmHeader.writeBigUInt64LE(1234567890123n, 0x18);
    const kwmMask = deriveKwmMask(kwmHeader);
    const kwmAudio = Buffer.allocUnsafe(plainFlac.length);
    for (let i = 0; i < plainFlac.length; i++) kwmAudio[i] = plainFlac[i] ^ kwmMask[i & 31];
    const kwmPath = path.join(tmp, 'sample.kwm');
    await fs.writeFile(kwmPath, Buffer.concat([kwmHeader, kwmAudio]));
    fixtures.push({ name: 'KWM', path: kwmPath });

    for (const fixture of fixtures) {
      const outcome = await runConversion({
        input: fixture.path,
        output_format: 'original',
        output_dir: outDir,
      }, { config: {} });
      assert.equal(outcome.ok, true, `${fixture.name} pipeline`);
      const result = outcome.results[0];
      assert.equal(result.verified, true);
      assert.equal(result.sourceFormat, 'flac');
      assert.equal(sha256(await fs.readFile(result.output)), originalHash);

      // Ordinary input/output conversion still works through the same pipeline.
      const mp3 = await runConversion({
        input: fixture.path,
        output_format: 'mp3',
        output_dir: outDir,
        bitrate_kbps: 128,
      }, { config: {} });
      assert.equal(mp3.ok, true, `${fixture.name} -> mp3`);
      assert.equal(mp3.results[0].verified, true);
    }

    // Mixed-format batch: a folder is the batch input, ordinary audio files in
    // the same folder are ignored, and every encrypted file gets the same
    // selected output format.
    const batchDir = path.join(tmp, 'batch');
    const batchOut = path.join(tmp, 'batch-out');
    await fs.mkdir(batchDir, { recursive: true });
    for (const fixture of fixtures) {
      const extension = fixture.path.slice(fixture.path.lastIndexOf('.'));
      await fs.copyFile(fixture.path, path.join(batchDir, `${fixture.name.toLowerCase()}${extension}`));
    }
    await fs.copyFile(wavPath, path.join(batchDir, 'ordinary-audio.wav'));
    const batch = await runConversion({
      input: batchDir,
      output_format: 'mp3',
      output_dir: batchOut,
      bitrate_kbps: 128,
    }, { config: {} });
    assert.equal(batch.ok, true);
    assert.equal(batch.results.length, 5);
    assert.equal(batch.successCount, 5);
    assert.equal(batch.results.some((r) => r.input.endsWith('ordinary-audio.wav')), true);
    assert.equal(batch.results.every((r) => r.verified), true);
    const batchOutputs = (await fs.readdir(batchOut)).filter((name) => name.endsWith('.mp3'));
    assert.equal(batchOutputs.length, 5);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('ordinary audio folder batches copy same-format files and exclude nested output folders', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'plain-'));
  try {
    const wavPath = path.join(tmp, 'source.wav');
    const flacPath = path.join(tmp, 'source.flac');
    await fs.writeFile(wavPath, makeWav({ seconds: 0.3 }));
    const encoded = await runProcess(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, '-c:a', 'flac', flacPath,
    ], { timeoutMs: 60000 });
    assert.equal(encoded.code, 0);
    const originalFlac = await fs.readFile(flacPath);

    const plainDir = path.join(tmp, 'plain');
    await fs.mkdir(plainDir);
    const ordinaryWav = path.join(plainDir, 'ordinary.wav');
    const sameFormat = path.join(plainDir, 'same-format.flac');
    await fs.copyFile(wavPath, ordinaryWav);
    await fs.copyFile(flacPath, sameFormat);
    await fs.writeFile(path.join(plainDir, 'notes.txt'), 'not audio');
    const outDir = path.join(plainDir, 'converted');

    const first = await runConversion({
      input: plainDir,
      output_format: 'flac',
      output_dir: outDir,
    }, { config: {} });
    assert.equal(first.ok, true);
    assert.equal(first.results.length, 2);
    assert.equal(first.successCount, 2);
    const copied = first.results.find((result) => result.input === sameFormat);
    assert.ok(copied);
    assert.equal(copied.format, 'flac');
    assert.equal(sha256(await fs.readFile(copied.output)), sha256(originalFlac));
    const outputsAfterFirst = await fs.readdir(outDir);
    assert.equal(outputsAfterFirst.length, 2);

    // A nested output folder from the previous run is excluded from the next scan.
    const second = await runConversion({
      input: plainDir,
      output_format: 'flac',
      output_dir: outDir,
    }, { config: {} });
    assert.equal(second.ok, true);
    assert.equal(second.results.length, 2);
    assert.equal(second.results.every((result) => !result.input.startsWith(outDir)), true);
    assert.equal((await fs.readdir(outDir)).length, 4);

    // Same-format single-file conversion into the source folder is a verified no-op.
    const before = (await fs.readdir(plainDir)).length;
    const noop = await runConversion({
      input: sameFormat,
      output_format: 'flac',
      output_dir: plainDir,
    }, { config: {} });
    assert.equal(noop.ok, true);
    assert.equal(noop.results[0].output, sameFormat);
    assert.equal(noop.results[0].verified, true);
    assert.equal((await fs.readdir(plainDir)).length, before);

    // "original" for ordinary input keeps the source bytes and extension.
    const originalOut = path.join(tmp, 'original-out');
    const original = await runConversion({
      input: ordinaryWav,
      output_format: 'original',
      output_dir: originalOut,
    }, { config: {} });
    assert.equal(original.ok, true);
    assert.equal(original.results[0].verified, true);
    assert.equal(path.extname(original.results[0].output), '.wav');
    assert.equal(sha256(await fs.readFile(original.results[0].output)), sha256(await fs.readFile(ordinaryWav)));
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('runConversion pipeline decrypts UC, Xiami, Ximalaya, Migu, and JOOX fixtures', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'extra-'));
  const fixturesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
  try {
    const wavPath = path.join(tmp, 'fixture.wav');
    const flacPath = path.join(tmp, 'fixture.flac');
    await fs.writeFile(wavPath, makeWav({ seconds: 0.5 }));
    const encoded = await runProcess(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, '-c:a', 'flac', flacPath,
    ], { timeoutMs: 60000 });
    assert.equal(encoded.code, 0);
    const plainFlac = await fs.readFile(flacPath);
    assert.ok(plainFlac.length >= 1024);
    const originalHash = sha256(plainFlac);
    const outDir = path.join(tmp, 'out');

    // NetEase UC cache
    const ucPath = path.join(tmp, 'sample.uc');
    await fs.writeFile(ucPath, Buffer.from(plainFlac.map((byte) => byte ^ 0xa3)));

    // Xiami .xm
    const xmRawKey = 0x42;
    const xmDecryptKey = (xmRawKey - 1) & 0xff;
    const xmHeader = Buffer.alloc(16);
    Buffer.from('ifmtFLAC', 'ascii').copy(xmHeader, 0);
    xmHeader.set([0xfe, 0xfe, 0xfe, 0xfe], 8);
    xmHeader[0x0f] = xmRawKey;
    const xmAudio = Buffer.allocUnsafe(plainFlac.length);
    for (let i = 0; i < plainFlac.length; i++) xmAudio[i] = (xmDecryptKey - plainFlac[i]) & 0xff;
    const xmPath = path.join(tmp, 'sample.xm');
    await fs.writeFile(xmPath, Buffer.concat([xmHeader, xmAudio]));

    // Ximalaya x2m/x3m
    const xmlyFixtures = [];
    for (const [kind, init, step, keyText] of [
      ['x2m', 0.615243, 3.837465, 'xmly'],
      ['x3m', 0.726354, 3.948576, '3989d111aad5613940f4fc44b639b292'],
    ]) {
      const table = generateXimalayaScrambleTable(init, step);
      const key = Buffer.from(keyText, 'ascii');
      const encrypted = Buffer.from(plainFlac);
      for (let i = 0; i < 1024; i++) encrypted[table[i]] = plainFlac[i] ^ key[i % key.length];
      const file = path.join(tmp, `sample.${kind}`);
      await fs.writeFile(file, encrypted);
      xmlyFixtures.push(file);
    }

    // JOOX .ofl_en V4
    const jooxUuid = '0'.repeat(32);
    const jooxSalt = Buffer.from([
      0xa4, 0x0b, 0xc8, 0x34, 0xd6, 0x95, 0xf3, 0x13,
      0x23, 0x23, 0x43, 0x23, 0x54, 0x63, 0x83, 0xf3,
    ]);
    const jooxKey = crypto.pbkdf2Sync(Buffer.from(jooxUuid, 'utf8'), jooxSalt, 1000, 16, 'sha1');
    const cipher = crypto.createCipheriv('aes-128-ecb', jooxKey, null);
    const jooxCiphertext = Buffer.concat([cipher.update(plainFlac), cipher.final()]);
    const jooxHeader = Buffer.alloc(12);
    Buffer.from('E!04', 'ascii').copy(jooxHeader, 0);
    jooxHeader.writeBigUInt64BE(BigInt(plainFlac.length), 4);
    const jooxPath = path.join(tmp, 'sample.ofl_en');
    await fs.writeFile(jooxPath, Buffer.concat([jooxHeader, jooxCiphertext]));

    const fixtures = [
      { name: 'UC', path: ucPath, sourceFormat: 'flac' },
      { name: 'Xiami', path: xmPath, sourceFormat: 'flac' },
      { name: 'X2M', path: xmlyFixtures[0], sourceFormat: 'flac' },
      { name: 'X3M', path: xmlyFixtures[1], sourceFormat: 'flac' },
      { name: 'JOOX', path: jooxPath, sourceFormat: 'flac', jooxUuid },
      { name: 'Migu', path: path.join(fixturesDir, 'test.mg3d'), sourceFormat: 'ogg' },
      { name: 'Xiami reference', path: path.join(fixturesDir, 'test.xm'), sourceFormat: 'ogg' },
    ];

    for (const fixture of fixtures) {
      const outcome = await runConversion({
        input: fixture.path,
        output_format: 'original',
        output_dir: outDir,
        joox_uuid: fixture.jooxUuid,
      }, { config: {} });
      assert.equal(outcome.ok, true, `${fixture.name} pipeline`);
      const result = outcome.results[0];
      assert.equal(result.verified, true);
      assert.equal(result.sourceFormat, fixture.sourceFormat);
      if (fixture.sourceFormat === 'flac') {
        assert.equal(sha256(await fs.readFile(result.output)), originalHash);
      }
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('folder scanning reaches deeply nested ordinary audio', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'deep-'));
  try {
    const inputRoot = path.join(tmp, 'input');
    let dir = inputRoot;
    for (let i = 0; i < 12; i++) dir = path.join(dir, `level-${i}`);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'deep.wav');
    await fs.writeFile(file, makeWav({ seconds: 0.2 }));

    const outcome = await runConversion({
      input: inputRoot,
      output_format: 'mp3',
      output_dir: path.join(tmp, 'output'),
    }, { config: {} });
    assert.equal(outcome.ok, true);
    assert.equal(outcome.results.length, 1);
    assert.equal(outcome.results[0].input, file);
    assert.equal(outcome.results[0].verified, true);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('ordinary AIFF, WavPack, AAC, Opus, and WMA inputs convert to MP3', {
  skip: ffmpegAvailable ? false : 'FFmpeg not available; run scripts/fetch-ffmpeg.ps1 or install ffmpeg',
}, async () => {
  const testRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
  await fs.mkdir(testRoot, { recursive: true });
  const tmp = await fs.mkdtemp(path.join(testRoot, 'inputs-'));
  try {
    const wavPath = path.join(tmp, 'source.wav');
    await fs.writeFile(wavPath, makeWav({ seconds: 0.3, sampleRate: 48000 }));
    const specs = [
      { name: 'AIFF', file: 'input.aiff', args: ['-c:a', 'pcm_s16be'] },
      { name: 'WavPack', file: 'input.wv', args: ['-c:a', 'wavpack'] },
      { name: 'AAC', file: 'input.aac', args: ['-c:a', 'aac', '-b:a', '128k', '-f', 'adts'] },
      { name: 'Opus', file: 'input.opus', args: ['-c:a', 'libopus', '-b:a', '128k'] },
      { name: 'WMA', file: 'input.wma', args: ['-c:a', 'wmav2', '-b:a', '128k'] },
    ];
    for (const spec of specs) {
      const input = path.join(tmp, spec.file);
      const encoded = await runProcess(ffmpeg, [
        '-y', '-hide_banner', '-loglevel', 'error', '-i', wavPath, ...spec.args, input,
      ], { timeoutMs: 60000 });
      assert.equal(encoded.code, 0, `encode ${spec.name}`);
      const outcome = await runConversion({
        input,
        output_format: 'mp3',
        output_dir: path.join(tmp, 'out'),
      }, { config: {} });
      assert.equal(outcome.ok, true, `${spec.name} -> MP3`);
      assert.equal(outcome.results[0].verified, true, `${spec.name} verified`);
      assert.equal(outcome.results[0].format, 'mp3');
    }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
