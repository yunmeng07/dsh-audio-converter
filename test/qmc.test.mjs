import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectFormat,
  qmc1Decrypt,
  deriveKey,
  decryptQmc2WithEkey,
  inspectEncryptedInput,
  isEncryptedFileName,
  isPlainAudioFileName,
} from '../lib/qmc.js';
import { KGM_MAGIC, KWM_MAGIC_1, NCM_MAGIC, VPR_MAGIC } from '../lib/magic.js';

test('detectFormat recognizes standard audio headers', () => {
  assert.equal(detectFormat(Buffer.from('fLaCxxxxxxxx')), 'flac');
  assert.equal(detectFormat(Buffer.from('OggSxxxxxxxx')), 'ogg');
  assert.equal(detectFormat(Buffer.from('0000ftypM4A ')), 'm4a');
  assert.equal(detectFormat(Buffer.from('ID3\x04xxxxxxxx')), 'mp3');
  assert.equal(detectFormat(Buffer.from([0xff, 0xf1, 0x50, 0x80])), 'aac');
  assert.equal(detectFormat(Buffer.from('MAC xxxxxxxx')), 'ape');
  assert.equal(detectFormat(Buffer.concat([Buffer.from('FORM'), Buffer.alloc(4), Buffer.from('AIFF')])), 'aiff');
  assert.equal(detectFormat(Buffer.from('wvpkxxxxxxxx')), 'wv');
  assert.equal(detectFormat(Buffer.from([0xff, 0xfb, 0x90, 0x00])), 'mp3');
  assert.equal(detectFormat(Buffer.from('RIFF0000WAVE')), 'wav');
  assert.equal(detectFormat(Buffer.from('not audio')), 'bin');
});

test('QMC1 cipher is deterministic and self-inverse', () => {
  const original = Buffer.from(Array.from({ length: 4096 }, (_, i) => i & 0xff));
  const once = Buffer.from(original);
  qmc1Decrypt(once);
  assert.notDeepEqual(once, original);
  assert.equal(once[0], original[0] ^ 0xc3);
  const twice = Buffer.from(once);
  qmc1Decrypt(twice);
  assert.deepEqual(twice, original);
});

test('deriveKey accepts raw 8-byte and 64-byte keys', () => {
  const raw8 = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(deriveKey(raw8.toString('base64')), raw8);
  const raw64 = Buffer.from(Array.from({ length: 64 }, (_, i) => (i * 37 + 11) & 0xff));
  assert.deepEqual(deriveKey(raw64.toString('base64')), raw64);
});

test('QMC2 map and RC4 paths are symmetric', () => {
  const shortKey = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 17 + 3) & 0xff));
  const original = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7 + 5) & 0xff));
  const mapped = Buffer.from(original);
  decryptQmc2WithEkey(mapped, shortKey.toString('base64'));
  assert.notDeepEqual(mapped, original);
  decryptQmc2WithEkey(mapped, shortKey.toString('base64'));
  assert.deepEqual(mapped, original);

  const longKey = Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 73 + 19) & 0xff));
  const longOriginal = Buffer.from(Array.from({ length: 20000 }, (_, i) => (i * 11 + 1) & 0xff));
  const rc4Data = Buffer.from(longOriginal);
  decryptQmc2WithEkey(rc4Data, longKey.toString('base64'));
  assert.notDeepEqual(rc4Data, longOriginal);
  decryptQmc2WithEkey(rc4Data, longKey.toString('base64'));
  assert.deepEqual(rc4Data, longOriginal);
});

function writeUtf16Field(buffer, offset, text, length) {
  const encoded = Buffer.from(text, 'utf16le');
  encoded.copy(buffer, offset, 0, Math.min(encoded.length, length - 2));
}

test('inspectEncryptedInput classifies QQ Music, NetEase, Kugou, and Kuwo layouts', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-audio-converter-qmc-'));
  try {
    const audio = Buffer.alloc(128, 0xab);

    // musicex: 192-byte footer with metadata + trailer [size u32][version u32]["musicex\0"].
    const footer = Buffer.alloc(192);
    writeUtf16Field(footer, 0x0c, '001KwZyW4YnSeE', 60);
    writeUtf16Field(footer, 0x48, 'F0M0001KwZyW4YnSeE.mflac', 68);
    footer.writeUInt32LE(192, 176);
    footer.writeUInt32LE(1, 180);
    footer.write('musicex\0', 184, 'ascii');
    const musicexPath = path.join(dir, 'sample.mflac');
    await fs.writeFile(musicexPath, Buffer.concat([audio, footer]));
    const musicex = inspectEncryptedInput(musicexPath);
    assert.equal(musicex.type, 'qmc2');
    assert.equal(musicex.variant, 'musicex');
    assert.equal(musicex.audioLength, audio.length);
    assert.equal(musicex.footer.mid, '001KwZyW4YnSeE');
    assert.equal(musicex.footer.filename, 'F0M0001KwZyW4YnSeE.mflac');
    assert.equal(musicex.expectedFormat, 'flac');

    // QTag: [audio][meta][u32 BE meta size]["QTag"].
    const meta = Buffer.from('fake-ekey,001KwZyW4YnSeE,test', 'utf8');
    const metaSize = Buffer.alloc(4);
    metaSize.writeUInt32BE(meta.length, 0);
    const qtagPath = path.join(dir, 'qtag.mflac');
    await fs.writeFile(qtagPath, Buffer.concat([audio, meta, metaSize, Buffer.from('QTag', 'ascii')]));
    const qtag = inspectEncryptedInput(qtagPath);
    assert.equal(qtag.type, 'qmc2');
    assert.equal(qtag.variant, 'qtag');
    assert.equal(qtag.ekey, 'fake-ekey');
    assert.equal(qtag.audioLength, audio.length);

    // QMC2 v1: [audio][raw key][u32 LE key size].
    const rawKey = Buffer.alloc(16, 0x42);
    const keySize = Buffer.alloc(4);
    keySize.writeUInt32LE(rawKey.length, 0);
    const v1Path = path.join(dir, 'v1.mflac');
    await fs.writeFile(v1Path, Buffer.concat([audio, rawKey, keySize]));
    const v1 = inspectEncryptedInput(v1Path);
    assert.equal(v1.type, 'qmc2');
    assert.equal(v1.variant, 'v1');
    assert.equal(v1.ekey, rawKey.toString('base64'));
    assert.equal(v1.audioLength, audio.length);
    assert.equal(v1.expectedFormat, 'flac');

    // QMC1 with the optional v1 footer; the footer is stripped from audioLength.
    const qmcPath = path.join(dir, 'sample.qmc0');
    await fs.writeFile(qmcPath, Buffer.concat([audio, rawKey, keySize]));
    const qmc = inspectEncryptedInput(qmcPath);
    assert.equal(qmc.type, 'qmc1');
    assert.equal(qmc.expectedFormat, 'mp3');
    assert.equal(qmc.audioLength, audio.length);

    // Ordinary MP3 with an ID3 header.
    const plainPath = path.join(dir, 'plain.mp3');
    await fs.writeFile(plainPath, Buffer.concat([Buffer.from('ID3\x04xxxx', 'binary'), Buffer.alloc(128)]));
    const plain = inspectEncryptedInput(plainPath);
    assert.equal(plain.type, 'plain');
    assert.equal(plain.format, 'mp3');

    // NetEase, Kugou, and Kuwo are recognized by magic before extension.
    const ncmPath = path.join(dir, 'song.ncm');
    await fs.writeFile(ncmPath, Buffer.concat([NCM_MAGIC, Buffer.alloc(64)]));
    assert.equal(inspectEncryptedInput(ncmPath).type, 'ncm');

    const kgmPath = path.join(dir, 'song.kgm.flac');
    await fs.writeFile(kgmPath, Buffer.concat([KGM_MAGIC, Buffer.alloc(64)]));
    assert.equal(inspectEncryptedInput(kgmPath).type, 'kgm');

    const vprPath = path.join(dir, 'song.vpr');
    await fs.writeFile(vprPath, Buffer.concat([VPR_MAGIC, Buffer.alloc(64)]));
    assert.equal(inspectEncryptedInput(vprPath).type, 'kgm');

    const kwmPath = path.join(dir, 'song.kwm');
    await fs.writeFile(kwmPath, Buffer.concat([KWM_MAGIC_1, Buffer.alloc(1200)]));
    const kwm = inspectEncryptedInput(kwmPath);
    assert.equal(kwm.type, 'kwm');
    assert.equal(kwm.variant, 'magic');

    const legacyKwmPath = path.join(dir, 'legacy.kwm');
    await fs.writeFile(legacyKwmPath, Buffer.alloc(2048));
    const legacyKwm = inspectEncryptedInput(legacyKwmPath);
    assert.equal(legacyKwm.type, 'kwm');
    assert.equal(legacyKwm.variant, 'legacy');

    assert.equal(isEncryptedFileName('song.kgm.flac'), true);
    assert.equal(isEncryptedFileName('song.vpr.flac'), true);
    assert.equal(isEncryptedFileName('song.ncm'), true);
    assert.equal(isEncryptedFileName('song.flac'), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('classifies UC, Xiami, Ximalaya, Migu, JOOX, and additional QQ extensions', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-audio-extra-'));
  try {
    const cases = [
      ['song.uc', Buffer.alloc(64), 'uc'],
      ['song.x2m', Buffer.alloc(2048), 'x2m'],
      ['song.x3m', Buffer.alloc(2048), 'x3m'],
      ['song.mg3d', Buffer.alloc(4096), 'mg3d'],
      ['song.qmc4', Buffer.alloc(1024), 'qmc1'],
      ['song.qmc6', Buffer.alloc(1024), 'qmc1'],
      ['song.qmc8', Buffer.alloc(1024), 'qmc1'],
      ['song.tkm', Buffer.alloc(1024), 'qmc1'],
    ];
    for (const [name, data, expectedType] of cases) {
      const filePath = path.join(dir, name);
      await fs.writeFile(filePath, data);
      const classification = inspectEncryptedInput(filePath);
      assert.equal(classification.type, expectedType, name);
    }

    const xiami = Buffer.alloc(64);
    Buffer.from('ifmtFLAC', 'ascii').copy(xiami, 0);
    xiami.set([0xfe, 0xfe, 0xfe, 0xfe], 8);
    const xiamiPath = path.join(dir, 'song.xm');
    await fs.writeFile(xiamiPath, xiami);
    assert.equal(inspectEncryptedInput(xiamiPath).type, 'xiami');

    const jooxData = Buffer.concat([Buffer.from('E!04', 'ascii'), Buffer.alloc(100)]);
    const jooxPath = path.join(dir, 'song.ofl_en');
    await fs.writeFile(jooxPath, jooxData);
    assert.equal(inspectEncryptedInput(jooxPath).type, 'joox');

    assert.equal(isEncryptedFileName('song.ofl_en'), true);
    assert.equal(isEncryptedFileName('song.uc'), true);
    assert.equal(isEncryptedFileName('song.xm'), true);
    assert.equal(isEncryptedFileName('song.x2m'), true);
    assert.equal(isEncryptedFileName('song.x3m'), true);
    assert.equal(isEncryptedFileName('song.mg3d'), true);
    assert.equal(isEncryptedFileName('song.qmc8'), true);
    assert.equal(isEncryptedFileName('song.tkm'), true);
    assert.equal(isEncryptedFileName('song.uc!'), false);
    assert.equal(isPlainAudioFileName('song.mp3'), true);
    assert.equal(isPlainAudioFileName('song.aac'), true);
    assert.equal(isPlainAudioFileName('song.opus'), true);
    assert.equal(isPlainAudioFileName('song.ape'), true);
    assert.equal(isPlainAudioFileName('song.aiff'), true);
    assert.equal(isPlainAudioFileName('song.wv'), true);
    assert.equal(isPlainAudioFileName('song.mflac'), false);
    assert.equal(isPlainAudioFileName('song.txt'), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
