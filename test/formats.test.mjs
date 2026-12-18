import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { decryptNcm } from '../lib/ncm.js';
import {
  decryptKgm,
  loadKugouPublicKey,
  MEND_TABLE,
  scramble,
  KGM_HEADER_LEN,
  KGM_BLOCK,
  KGM_PHASE_PERIOD,
  KGM_SLOT_KEY,
  KGM_SIGNATURE,
} from '../lib/kgm.js';
import { decryptKwm, deriveKwmMask, KWM_HEADER_LEN } from '../lib/kwm.js';
import { KGM_MAGIC, VPR_MAGIC, KWM_MAGIC_1, NCM_MAGIC } from '../lib/magic.js';

function refNcmKeystream(audioKey) {
  const box = new Uint8Array(256);
  for (let i = 0; i < 256; i++) box[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + box[i] + (audioKey[i % audioKey.length] & 0xff)) & 0xff;
    [box[i], box[j]] = [box[j], box[i]];
  }
  const stream = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const index = (i + 1) & 0xff;
    const a = box[index];
    stream[i] = box[(a + box[(a + index) & 0xff]) & 0xff];
  }
  return stream;
}

function buildNcmFixture(audio, audioKey) {
  const coreKey = Buffer.from('687A4852416D736F356B496E62617857', 'hex');
  const cipher = crypto.createCipheriv('aes-128-ecb', coreKey, null);
  const keyCipher = Buffer.concat([cipher.update(Buffer.concat([Buffer.from('neteasecloudmusic', 'ascii'), audioKey])), cipher.final()]);
  for (let i = 0; i < keyCipher.length; i++) keyCipher[i] ^= 0x64;
  const stream = refNcmKeystream(audioKey);
  const encryptedAudio = Buffer.allocUnsafe(audio.length);
  for (let i = 0; i < audio.length; i++) encryptedAudio[i] = audio[i] ^ stream[i & 0xff];

  const prefix = Buffer.alloc(10);
  NCM_MAGIC.copy(prefix, 0);
  const keyLen = Buffer.alloc(4);
  keyLen.writeUInt32LE(keyCipher.length, 0);
  const metaLen = Buffer.alloc(4); // no metadata
  const gap = Buffer.alloc(5);
  const imageSpace = Buffer.alloc(4); // no cover
  const imageLen = Buffer.alloc(4);
  return Buffer.concat([prefix, keyLen, keyCipher, metaLen, gap, imageSpace, imageLen, encryptedAudio]);
}

test('NCM decrypts the AES-protected stream key and audio keystream', () => {
  const audioKey = crypto.createHash('sha512').update('dsh-audio-converter-ncm-test').digest();
  const audio = Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 31 + 7) & 0xff));
  const fixture = buildNcmFixture(audio, audioKey);
  assert.equal(fixture.subarray(0, 8).toString('ascii'), 'CTENFDAM');
  assert.deepEqual(decryptNcm(fixture), audio);
});

test('KWM decrypts the header-key format and the legacy recovered-key format', () => {
  const plain = Buffer.concat([Buffer.from('fLaC', 'ascii'), Buffer.alloc(1200, 0x5a)]);

  // Newer layout: 16-byte magic, 8-byte key material at 0x18, audio at 0x400.
  const header = Buffer.alloc(KWM_HEADER_LEN);
  KWM_MAGIC_1.copy(header, 0);
  header.writeBigUInt64LE(1234567890123456789n, 0x18);
  const ncmLikeMask = deriveKwmMask(header);
  const encrypted = Buffer.allocUnsafe(plain.length);
  for (let i = 0; i < plain.length; i++) encrypted[i] = plain[i] ^ ncmLikeMask[i & 31];
  assert.deepEqual(decryptKwm(Buffer.concat([header, encrypted])), plain);

  // Some variants store only a 32-bit seed at 0x18; bytes at 0x1c may be
  // unrelated. The mask is the repeated decimal seed XOR the fixed string.
  const header32 = Buffer.alloc(KWM_HEADER_LEN);
  KWM_MAGIC_1.copy(header32, 0);
  header32.writeUInt32LE(12345, 0x18);
  header32.writeUInt32LE(0xdeadbeef, 0x1c);
  const decimal = '12345'.padEnd(32, '12345');
  const mask32 = Buffer.from(Array.from({ length: 32 }, (_, i) => (
    'MoOtOiTvINGwd2E6n0E1i7L5t2IoOoNk'.charCodeAt(i) ^ decimal.charCodeAt(i)
  )));
  const encrypted32 = Buffer.allocUnsafe(plain.length);
  for (let i = 0; i < plain.length; i++) encrypted32[i] = plain[i] ^ mask32[i & 31];
  assert.deepEqual(decryptKwm(Buffer.concat([header32, encrypted32])), plain);

  // Legacy layout: 1024 zero bytes followed by a 32-byte repeating XOR key.
  // Leading plaintext zero blocks repeat the key in ciphertext, which lets the
  // legacy key recovery find and validate it.
  const legacyKey = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 23 + 101) & 0xff));
  const legacyPlain = Buffer.concat([Buffer.alloc(96), plain]);
  const legacyBody = Buffer.allocUnsafe(legacyPlain.length);
  for (let i = 0; i < legacyPlain.length; i++) legacyBody[i] = legacyPlain[i] ^ legacyKey[i & 31];
  const legacyFile = Buffer.concat([Buffer.alloc(KWM_HEADER_LEN), legacyBody]);
  assert.deepEqual(decryptKwm(legacyFile), plain);
});

test('KGM/KGMA/VPR decrypts v2/v3/v4 schemes and rejects version 5', () => {
  const publicKey = loadKugouPublicKey();
  assert.ok(publicKey.length > 1024 * 1024);
  const vprMask = [0x25, 0xdf, 0xe8, 0xa6, 0x75, 0x1e, 0x75, 0x0e, 0x2f, 0x80, 0xf3, 0x2d, 0xb8, 0xb6, 0xe3, 0x11, 0x00];
  const plain = Buffer.concat([Buffer.from('fLaC', 'ascii'), Buffer.alloc(4099, 0x3c)]);
  const cryptoTest = Buffer.from(Array.from({ length: 16 }, (_, i) => (i * 13 + 5) & 0xff));
  const ownKey = Buffer.concat([cryptoTest, Buffer.from([0])]);
  const blockCount = Math.ceil(plain.length / KGM_BLOCK);

  function encryptFixture(magic, version) {
    const encrypted = Buffer.allocUnsafe(plain.length);
    const isVpr = magic === VPR_MAGIC;
    for (let blockIndex = 0; blockIndex < blockCount; blockIndex++) {
      const phase = blockIndex % KGM_PHASE_PERIOD;
      const base = phase * KGM_BLOCK;
      const pubValue = publicKey[blockIndex];
      const start = blockIndex * KGM_BLOCK;
      const end = Math.min(start + KGM_BLOCK, plain.length);
      for (let off = start; off < end; off++) {
        const col = off - start;
        const n = base + col;
        const ownIdx = n % 17;
        const pubIdx = n % MEND_TABLE.length;
        const xormask = scramble(pubValue ^ MEND_TABLE[pubIdx]);
        const postMask = isVpr ? vprMask[off % 17] : 0;
        encrypted[off] = scramble(plain[off] ^ xormask ^ postMask) ^ ownKey[ownIdx];
      }
    }
    const header = Buffer.alloc(KGM_HEADER_LEN);
    magic.copy(header, 0);
    header.writeUInt32LE(KGM_HEADER_LEN, 0x10);
    header.writeUInt32LE(version, 0x14);
    cryptoTest.copy(header, 0x1c);
    return Buffer.concat([header, encrypted]);
  }

  for (const version of [1, 2, 3, 4]) {
    assert.deepEqual(decryptKgm(encryptFixture(KGM_MAGIC, version)), plain);
  }
  assert.deepEqual(decryptKgm(encryptFixture(VPR_MAGIC, 4)), plain);
  assert.throws(() => decryptKgm(encryptFixture(KGM_MAGIC, 5)), /KGG|版本 5/);

  // Version 2: fixed 4-byte slot key + self-inverse scramble.
  const t2Header = Buffer.alloc(KGM_HEADER_LEN);
  KGM_MAGIC.copy(t2Header, 0);
  t2Header.writeUInt32LE(KGM_HEADER_LEN, 0x10);
  t2Header.writeUInt32LE(2, 0x14);
  t2Header.writeUInt32LE(1, 0x18);
  for (let i = 0; i < 16; i++) {
    t2Header[0x1c + i] = scramble(KGM_SIGNATURE[i] ^ KGM_SLOT_KEY[i % 4]);
  }
  const t2Audio = Buffer.allocUnsafe(plain.length);
  for (let i = 0; i < plain.length; i++) {
    t2Audio[i] = scramble(plain[i] ^ KGM_SLOT_KEY[i % 4]);
  }
  assert.deepEqual(decryptKgm(Buffer.concat([t2Header, t2Audio])), plain);

  // Version 3: MD5-derived slot/file keys + per-position mask.
  function hashKey(data) {
    const digest = crypto.createHash('md5').update(data).digest();
    for (let i = 0; i < 8; i += 2) {
      let temp = digest[i];
      digest[i] = digest[14 - i];
      digest[14 - i] = temp;
      temp = digest[i + 1];
      digest[i + 1] = digest[15 - i];
      digest[15 - i] = temp;
    }
    return digest;
  }
  const slotKey = hashKey(KGM_SLOT_KEY);
  const rawFileKey = Buffer.from(Array.from({ length: 16 }, (_, i) => (i * 29 + 7) & 0xff));
  const fileKey = Buffer.concat([hashKey(rawFileKey), Buffer.from([0x6b])]);
  const positionMask = (pos) => (pos ^ (pos >>> 8) ^ (pos >>> 16) ^ (pos >>> 24)) & 0xff;
  const t3Encrypt = (source, offset = 0) => {
    const out = Buffer.allocUnsafe(source.length);
    for (let i = 0; i < source.length; i++) {
      const pos = offset + i;
      out[i] = scramble(source[i] ^ slotKey[pos % 16] ^ positionMask(pos)) ^ fileKey[pos % 17];
    }
    return out;
  };
  const t3Header = Buffer.alloc(KGM_HEADER_LEN);
  KGM_MAGIC.copy(t3Header, 0);
  t3Header.writeUInt32LE(KGM_HEADER_LEN, 0x10);
  t3Header.writeUInt32LE(3, 0x14);
  t3Header.writeUInt32LE(1, 0x18);
  t3Encrypt(KGM_SIGNATURE, 0).copy(t3Header, 0x1c);
  rawFileKey.copy(t3Header, 0x2c);
  assert.deepEqual(decryptKgm(Buffer.concat([t3Header, t3Encrypt(plain, 0)])), plain);
});
