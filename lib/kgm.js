/**
 * Kugou Music .kgm/.kgma/.vpr decryption.
 *
 * KGM containers carry an encryption version at header offset 0x14. The
 * community-documented schemes are:
 *   version 2: T2 cipher (fixed 4-byte slot key + nibble scramble)
 *   version 3: T3 cipher (MD5-derived slot/file keys + position mask)
 *   version 4: public-key table cipher (one table byte per 16 audio bytes)
 *   version 5: KGG, key stored in the Kugou client database (not offline)
 * Some version 1 files follow the public-key layout. We validate the chosen
 * cipher against the decrypted header signature and/or the audio container
 * header, and fall back to the other ciphers if the version field disagrees.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { isKgmMagic, VPR_MAGIC } from './magic.js';
import { detectFormat } from './qmc.js';

export const KGM_HEADER_LEN = 1024;
export const KGM_BLOCK = 16;
export const KGM_PHASE_PERIOD = 17;

// Fixed slot key "l,/'".
export const KGM_SLOT_KEY = Buffer.from([0x6c, 0x2c, 0x2f, 0x27]);
export const KGM_SIGNATURE = Buffer.from([
  0x38, 0x85, 0xed, 0x92, 0x79, 0x5f, 0xf8, 0x4c,
  0xb3, 0x03, 0x61, 0x41, 0x16, 0xa0, 0x1d, 0x47,
]);
export const VPR_SIGNATURE = Buffer.from([
  0x1d, 0x5a, 0x05, 0x34, 0x0c, 0x41, 0x8d, 0x42,
  0x9c, 0x83, 0x92, 0x6c, 0xae, 0x16, 0xfe, 0x56,
]);

// Extra 17-byte post-XOR mask used by VPR files in the public-key scheme.
const VPR_MASK_DIFF = new Uint8Array([
  0x25, 0xdf, 0xe8, 0xa6, 0x75, 0x1e, 0x75, 0x0e, 0x2f,
  0x80, 0xf3, 0x2d, 0xb8, 0xb6, 0xe3, 0x11, 0x00,
]);

export const MEND_TABLE = new Uint8Array([
  0xb8, 0xd5, 0x3d, 0xb2, 0xe9, 0xaf, 0x78, 0x8c, 0x83, 0x33, 0x71, 0x51, 0x76, 0xa0, 0xcd, 0x37,
  0x2f, 0x3e, 0x35, 0x8d, 0xa9, 0xbe, 0x98, 0xb7, 0xe7, 0x8c, 0x22, 0xce, 0x5a, 0x61, 0xdf, 0x68,
  0x69, 0x89, 0xfe, 0xa5, 0xb6, 0xde, 0xa9, 0x77, 0xfc, 0xc8, 0xbd, 0xbd, 0xe5, 0x6d, 0x3e, 0x5a,
  0x36, 0xef, 0x69, 0x4e, 0xbe, 0xe1, 0xe9, 0x66, 0x1c, 0xf3, 0xd9, 0x02, 0xb6, 0xf2, 0x12, 0x9b,
  0x44, 0xd0, 0x6f, 0xb9, 0x35, 0x89, 0xb6, 0x46, 0x6d, 0x73, 0x82, 0x06, 0x69, 0xc1, 0xed, 0xd7,
  0x85, 0xc2, 0x30, 0xdf, 0xa2, 0x62, 0xbe, 0x79, 0x2d, 0x62, 0x62, 0x3d, 0x0d, 0x7e, 0xbe, 0x48,
  0x89, 0x23, 0x02, 0xa0, 0xe4, 0xd5, 0x75, 0x51, 0x32, 0x02, 0x53, 0xfd, 0x16, 0x3a, 0x21, 0x3b,
  0x16, 0x0f, 0xc3, 0xb2, 0xbb, 0xb3, 0xe2, 0xba, 0x3a, 0x3d, 0x13, 0xec, 0xf6, 0x01, 0x45, 0x84,
  0xa5, 0x70, 0x0f, 0x93, 0x49, 0x0c, 0x64, 0xcd, 0x31, 0xd5, 0xcc, 0x4c, 0x07, 0x01, 0x9e, 0x00,
  0x1a, 0x23, 0x90, 0xbf, 0x88, 0x1e, 0x3b, 0xab, 0xa6, 0x3e, 0xc4, 0x73, 0x47, 0x10, 0x7e, 0x3b,
  0x5e, 0xbc, 0xe3, 0x00, 0x84, 0xff, 0x09, 0xd4, 0xe0, 0x89, 0x0f, 0x5b, 0x58, 0x70, 0x4f, 0xfb,
  0x65, 0xd8, 0x5c, 0x53, 0x1b, 0xd3, 0xc8, 0xc6, 0xbf, 0xef, 0x98, 0xb0, 0x50, 0x4f, 0x0f, 0xea,
  0xe5, 0x83, 0x58, 0x8c, 0x28, 0x2c, 0x84, 0x67, 0xcd, 0xd0, 0x9e, 0x47, 0xdb, 0x27, 0x50, 0xca,
  0xf4, 0x63, 0x63, 0xe8, 0x97, 0x7f, 0x1b, 0x4b, 0x0c, 0xc2, 0xc1, 0x21, 0x4c, 0xcc, 0x58, 0xf5,
  0x94, 0x52, 0xa3, 0xf3, 0xd3, 0xe0, 0x68, 0xf4, 0x00, 0x23, 0xf3, 0x5e, 0x0a, 0x7b, 0x93, 0xdd,
  0xab, 0x12, 0xb2, 0x13, 0xe8, 0x84, 0xd7, 0xa7, 0x9f, 0x0f, 0x32, 0x4c, 0x55, 0x1d, 0x04, 0x36,
  0x52, 0xdc, 0x03, 0xf3, 0xf9, 0x4e, 0x42, 0xe9, 0x3d, 0x61, 0xef, 0x7c, 0xb6, 0xb3, 0x93, 0x50,
]);

const KEY_ASSET = fileURLToPath(new URL('./assets/kugou_key.bin.br', import.meta.url));
let cachedPublicKey = null;

/** Load the Brotli-compressed public key table (73,155,904 bytes). */
export function loadKugouPublicKey() {
  if (!cachedPublicKey) {
    cachedPublicKey = zlib.brotliDecompressSync(fs.readFileSync(KEY_ASSET));
  }
  return cachedPublicKey;
}

/** Public byte transform; scramble(scramble(v)) === v. */
export function scramble(value) {
  return (value ^ ((value & 0x0f) << 4)) & 0xff;
}

const OWN_INDEX = new Uint8Array(KGM_PHASE_PERIOD * KGM_BLOCK);
const PUB_INDEX = new Uint16Array(KGM_PHASE_PERIOD * KGM_BLOCK);
for (let phase = 0; phase < KGM_PHASE_PERIOD; phase++) {
  for (let col = 0; col < KGM_BLOCK; col++) {
    const n = phase * KGM_BLOCK + col;
    OWN_INDEX[n] = n % 17;
    PUB_INDEX[n] = n % MEND_TABLE.length;
  }
}

// MusicDecrypto's Kugou hash: MD5 followed by paired nibble-order swaps
// (0<->14, 1<->15, 2<->12, ...), not a plain byte reversal.
function hashKugouKey(data) {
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

let t3SlotKey = null;
function getT3SlotKey() {
  if (!t3SlotKey) t3SlotKey = hashKugouKey(KGM_SLOT_KEY);
  return t3SlotKey;
}

function getT3FileKey(raw16) {
  return Buffer.concat([hashKugouKey(raw16), Buffer.from([0x6b])]);
}

function decryptT2(data, offset = 0) {
  for (let i = 0; i < data.length; i++) {
    data[i] = scramble(data[i]) ^ KGM_SLOT_KEY[(offset + i) % KGM_SLOT_KEY.length];
  }
}

function decryptT3(data, offset, slotKey, fileKey) {
  for (let i = 0; i < data.length; i++) {
    const pos = offset + i;
    const positionMask = (pos ^ (pos >>> 8) ^ (pos >>> 16) ^ (pos >>> 24)) & 0xff;
    data[i] = scramble(data[i] ^ fileKey[pos % 17]) ^ slotKey[pos % 16] ^ positionMask;
  }
}

function signatureMatches(header, expected, decrypt) {
  const signature = Buffer.from(header.subarray(0x1c, 0x2c));
  decrypt(signature, 0);
  return signature.equals(expected);
}

function decryptPublicKeyScheme(data, audioOffset, isVpr) {
  const ownKey = Buffer.alloc(17);
  data.copy(ownKey, 0, 0x1c, 0x2c);
  ownKey[16] = 0;
  const publicKey = loadKugouPublicKey();
  const audio = data.subarray(audioOffset);
  const blockCount = Math.ceil(audio.length / KGM_BLOCK);
  if (blockCount > publicKey.length) {
    throw new Error('酷狗公钥表不足以覆盖这个文件的大小。');
  }
  const out = Buffer.allocUnsafe(audio.length);
  const xormask = new Uint8Array(KGM_BLOCK);
  for (let blockIndex = 0; blockIndex < blockCount; blockIndex++) {
    const phase = blockIndex % KGM_PHASE_PERIOD;
    const base = phase * KGM_BLOCK;
    const publicValue = publicKey[blockIndex];
    for (let col = 0; col < KGM_BLOCK; col++) {
      xormask[col] = scramble(publicValue ^ MEND_TABLE[PUB_INDEX[base + col]]);
    }
    const start = blockIndex * KGM_BLOCK;
    const end = Math.min(start + KGM_BLOCK, audio.length);
    for (let off = start; off < end; off++) {
      const col = off - start;
      out[off] = scramble(audio[off] ^ ownKey[OWN_INDEX[base + col]]) ^ xormask[col];
    }
  }
  if (isVpr) {
    for (let off = 0; off < out.length; off++) out[off] ^= VPR_MASK_DIFF[off % 17];
  }
  return out;
}

/** Decrypt a KGM/KGMA/VPR buffer and return the plain audio bytes. */
export function decryptKgm(buffer) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (!isKgmMagic(data.subarray(0, Math.min(16, data.length)))) {
    throw new Error('不是有效的酷狗 KGM/VPR 文件（magic 不匹配）');
  }
  if (data.length < 0x3c) throw new Error('酷狗 KGM 文件过短');
  const audioOffset = data.readUInt32LE(0x10);
  const cryptoVersion = data.readUInt32LE(0x14);
  if (cryptoVersion === 5) {
    throw new Error('这是 KGG（加密版本 5）：密钥保存在酷狗客户端密钥库中，无法用公开公钥表离线解密。');
  }
  if (audioOffset < 0x3c || audioOffset >= data.length) {
    throw new Error(`酷狗音频起始偏移异常：${audioOffset}`);
  }

  const isVpr = data.subarray(0, 16).equals(VPR_MAGIC);
  const expectedSignature = isVpr ? VPR_SIGNATURE : KGM_SIGNATURE;
  const audio = data.subarray(audioOffset);

  const tryT2 = () => {
    if (!signatureMatches(data, expectedSignature, decryptT2)) return null;
    const out = Buffer.from(audio);
    decryptT2(out);
    return out;
  };
  const tryT3 = () => {
    if (data.length < 0x3c) return null;
    const slotKey = getT3SlotKey();
    const fileKey = getT3FileKey(data.subarray(0x2c, 0x3c));
    if (!signatureMatches(data, expectedSignature, (target, offset) => decryptT3(target, offset, slotKey, fileKey))) return null;
    const out = Buffer.from(audio);
    decryptT3(out, 0, slotKey, fileKey);
    return out;
  };
  const tryPublic = () => decryptPublicKeyScheme(data, audioOffset, isVpr);

  const order = cryptoVersion === 2
    ? [tryT2, tryT3, tryPublic]
    : cryptoVersion === 3
      ? [tryT3, tryT2, tryPublic]
      : cryptoVersion === 4
        ? [tryPublic, tryT3, tryT2]
        : [tryPublic, tryT2, tryT3];

  for (const attempt of order) {
    let out = null;
    try { out = attempt(); } catch { out = null; }
    if (out && detectFormat(out) !== 'bin') return out;
  }
  throw new Error(`酷狗 KGM 解密失败（加密版本 ${cryptoVersion}）：算法、密钥或文件内容不匹配。`);
}
